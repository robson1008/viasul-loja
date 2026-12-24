/* Página da peça */
(function () {
  "use strict";

  var slug = location.pathname.split("/").filter(Boolean).pop();
  var dados = null;
  var produto = null;
  var foto = 0;
  var qtd = 1;
  var cor = "Cru natural";
  var sacola = [];
  var usuario = null;
  var favoritado = false;
  var qtdMax = 1;
  var CHAVE_SACOLA = "casacroche_sacola";

  function lerSacola() {
    try {
      var s = localStorage.getItem(CHAVE_SACOLA);
      sacola = s ? JSON.parse(s) || [] : [];
    } catch (e) { sacola = []; }
  }

  function gravarSacola() {
    try { localStorage.setItem(CHAVE_SACOLA, JSON.stringify(sacola)); } catch (e) {}
  }

  // itens vindos da vitrine têm só {id, qtd}: completa nome/preço/foto pelo catálogo
  var catalogoCache = null;

  function enriquecerSacola() {
    var faltando = sacola.filter(function (i) { return !i.nome || !i.preco; });
    if (!faltando.length) return;
    if (catalogoCache) {
      aplicarCatalogo(catalogoCache);
      return;
    }
    if (enriquecerSacola._indo) return;
    enriquecerSacola._indo = true;
    Loja.api("/catalogo").then(function (cat) {
      catalogoCache = cat.produtos || [];
      enriquecerSacola._indo = false;
      aplicarCatalogo(catalogoCache);
    }).catch(function () { enriquecerSacola._indo = false; });
  }

  function aplicarCatalogo(lista) {
    var mudou = false;
    sacola.forEach(function (item) {
      if (item.nome && item.preco) return;
      var p = lista.find(function (x) { return x.id === item.id; });
      if (!p) return;
      item.nome = p.nome;
      item.preco = p.preco_min;
      item.foto = p.imagens && p.imagens[0] ? p.imagens[0].arquivo : "";
      item.cor = item.cor || "Cru natural";
      item.medida = item.medida || "";
      mudou = true;
    });
    if (mudou) { gravarSacola(); renderSacola(); }
  }

  function mostrarEstoque() {
    var alvo = document.getElementById("estoque");
    var botao = document.getElementById("adicionar");
    if (produto.estoque <= 0) {
      alvo.textContent = "Esgotado no momento · fale com a gente para uma nova produção";
      alvo.className = "info-estoque esgotado";
      botao.disabled = true;
      botao.textContent = "Esgotado";
      return;
    }
    alvo.textContent = produto.estoque <= 3
      ? "Últimas " + produto.estoque + " unidades disponíveis"
      : produto.estoque + " unidades disponíveis";
    alvo.className = "info-estoque" + (produto.estoque <= 3 ? " ultimas" : "");
  }

  var aviso = document.getElementById("aviso");

  var CORES = [
    ["Cru natural", "#e6dccb"],
    ["Areia", "#d8c3a5"],
    ["Terracota", "#a9553d"],
    ["Oliva", "#5d6146"],
    ["Cacau", "#5b4438"]
  ];

  function mostrar(texto, ok) {
    aviso.textContent = texto;
    aviso.className = "aviso" + (ok ? " ok" : "");
    aviso.hidden = false;
    clearTimeout(mostrar.t);
    mostrar.t = setTimeout(function () { aviso.hidden = true; }, 4000);
  }

  function reais(v) { return Loja.reais(v); }

  /* ------------------------------------------------------------------ carga */

  Promise.all([Loja.api("/produto/" + slug), Loja.api("/eu")]).then(function (res) {
    dados = res[0];
    produto = dados.produto;
    usuario = res[1].usuario || null;

    document.title = produto.nome + " — Viasul";
    document.getElementById("nome").textContent = produto.nome;
    document.getElementById("descricao").textContent = produto.descricao;
    document.getElementById("categoria").textContent = dados.categoria ? dados.categoria.nome : "";
    document.getElementById("crumb-cat").textContent = dados.categoria ? dados.categoria.nome : "Vitrine";
    document.getElementById("crumb-cat").href = "/#vitrine";
    document.getElementById("crumb-nome").textContent = produto.nome;
    document.getElementById("codigo").textContent = String(produto.id).padStart(4, "0");
    document.getElementById("nota").textContent = produto.nota.toFixed(1).replace(".", ",");
    document.getElementById("votos").textContent = "(" + produto.votos + " avaliações)";
    document.getElementById("preco").textContent = "a partir de " + reais(produto.preco_min);
    document.getElementById("parcela").textContent = "ou " + Loja.parcelas(produto.preco_min);
    mostrarEstoque();
    qtdMax = Math.max(1, produto.estoque);
    document.getElementById("ano").textContent = new Date().getFullYear();
    lerSacola();
    if (sacola.some(function (i) { return !i.nome || !i.preco; })) {
      // item herdado da vitrine: espera o catálogo antes de desenhar
      Loja.api("/catalogo").then(function (cat) {
        catalogoCache = cat.produtos || [];
        aplicarCatalogo(catalogoCache);
        renderSacola();
      }).catch(function () { renderSacola(); });
    } else {
      renderSacola();
    }

    if (produto.preco_max && produto.preco_max > produto.preco_min) {
      var de = document.getElementById("preco-de");
      de.textContent = "até " + reais(produto.preco_max);
      de.hidden = false;
    }

    document.getElementById("whatsapp").href = Loja.linkWhats(
      dados.config.whatsapp,
      'Oi! Vi a peça "' + produto.nome + '" no site e quero saber sobre cor, prazo e valor.'
    );
    document.getElementById("whatsapp").target = "_blank";
    document.getElementById("whatsapp").rel = "noopener";

    montarGaleria();
    montarEstrelas();
    montarCores();
    montarAvaliacoes();
    montarRelacionados();

    if (usuario) {
      Loja.api("/conta").then(function (c) {
        favoritado = c.favoritos.some(function (f) { return f.id === produto.id; });
        pintarFavorito();
      }).catch(function () {});
    }
  }).catch(function (erro) {
    document.getElementById("nome").textContent = "Peça não encontrada";
    document.getElementById("peca-conteudo").hidden = true;
    mostrar(erro.message);
  });

  /* --------------------------------------------------------------- galeria */

  function montarGaleria() {
    var principal = document.getElementById("foto-principal");
    var mini = document.getElementById("galeria-mini");
    var conta = document.getElementById("galeria-conta");

    function ir(i) {
      foto = (i + produto.imagens.length) % produto.imagens.length;
      var img = produto.imagens[foto];
      principal.src = img.arquivo;
      principal.alt = img.alt || produto.nome;
      mini.querySelectorAll("button:not(.mini-vaga)").forEach(function (b, n) {
        b.setAttribute("aria-current", String(n === foto));
      });
      if (conta) conta.textContent = (foto + 1) + " / " + produto.imagens.length;
    }

    // sempre seis vagas: as fotos preenchem e o resto fica como moldura vazia
    var VAGAS = 6;
    for (var vaga = produto.imagens.length; vaga < VAGAS; vaga++) {
      var vazio = document.createElement("button");
      vazio.type = "button";
      vazio.className = "mini-vaga";
      vazio.tabIndex = -1;
      vazio.setAttribute("aria-hidden", "true");
      mini.appendChild(vazio);
    }

    if (produto.imagens.length > 1) {
      var frag = document.createDocumentFragment();
      produto.imagens.forEach(function (img, n) {
        var b = document.createElement("button");
        b.type = "button";
        b.setAttribute("aria-label", "Foto " + (n + 1));
        b.innerHTML = '<img src="' + img.arquivo + '" alt="' + (img.alt || "") + '" loading="lazy">';
        b.addEventListener("click", function () { ir(n); });
        frag.appendChild(b);
      });
      mini.insertBefore(frag, mini.firstChild);

      document.getElementById("foto-prev").addEventListener("click", function () { ir(foto - 1); });
      document.getElementById("foto-next").addEventListener("click", function () { ir(foto + 1); });
    } else {
      document.getElementById("foto-prev").hidden = true;
      document.getElementById("foto-next").hidden = true;
      if (conta) conta.hidden = true;
    }

    ir(0);
  }

  /* ------------------------------------------------------------ avaliação */

  function montarEstrelas() {
    var caixa = document.getElementById("estrelas-voto");
    caixa.innerHTML = "";
    for (var i = 1; i <= 5; i++) {
      var b = document.createElement("button");
      b.type = "button";
      b.textContent = "★";
      b.className = i <= Math.round(produto.nota) ? "cheia" : "";
      b.setAttribute("aria-label", "Dar nota " + i + " de 5");
      b.addEventListener("click", (function (valor) {
        return function () { votar(valor); };
      })(i));
      caixa.appendChild(b);
    }
  }

  function votar(nota) {
    Loja.avaliar({ produto_id: produto.id, nota: nota }).then(function (r) {
      produto.nota = r.nota;
      produto.votos = r.votos;
      document.getElementById("nota").textContent = r.nota.toFixed(1).replace(".", ",");
      document.getElementById("votos").textContent = "obrigada pela sua nota!";
      setTimeout(function () {
        document.getElementById("votos").textContent = "(" + r.votos + " avaliações)";
      }, 2600);
      montarEstrelas();
      montarAvaliacoes();
    }).catch(function (erro) {
      if (erro.status === 401) { location.href = "/entrar.html?voltar=/peca/" + slug; return; }
      mostrar(erro.message);
    });
  }

  /* ---------------------------------------------------------------- cores */

  function montarCores() {
    var caixa = document.getElementById("cores");
    caixa.innerHTML = "";
    CORES.forEach(function (par, i) {
      var b = document.createElement("button");
      b.type = "button";
      b.style.background = par[1];
      b.setAttribute("aria-label", par[0]);
      b.setAttribute("aria-pressed", String(i === 0));
      b.addEventListener("click", function () {
        cor = par[0];
        caixa.querySelectorAll("button").forEach(function (o) { o.setAttribute("aria-pressed", "false"); });
        b.setAttribute("aria-pressed", "true");
        document.getElementById("cor-escolhida").textContent = cor;
      });
      caixa.appendChild(b);
    });
  }

  /* --------------------------------------------------------------- ações */

  document.getElementById("mais").addEventListener("click", function () {
    qtd = Math.min(qtdMax, qtd + 1);
    document.getElementById("qtd-valor").textContent = qtd;
  });

  document.getElementById("menos").addEventListener("click", function () {
    qtd = Math.max(1, qtd - 1);
    document.getElementById("qtd-valor").textContent = qtd;
  });

  document.getElementById("adicionar").addEventListener("click", function () {
    if (produto.estoque <= 0) return;
    var medida = document.getElementById("medida").value.trim();
    var limite = Math.max(1, produto.estoque);
    var igual = sacola.find(function (i) {
      return i.id === produto.id && i.cor === cor && (i.medida || "") === medida;
    });
    var jaTem = igual ? igual.qtd : 0;
    if (jaTem >= limite) {
      mostrar("Só temos " + produto.estoque + " dessa peça.");
      return;
    }
    if (igual) {
      igual.qtd = Math.min(limite, igual.qtd + qtd);
    } else {
      sacola.push({
        id: produto.id,
        qtd: Math.min(limite, qtd),
        cor: cor,
        medida: medida,
        nome: produto.nome,
        preco: produto.preco_min,
        foto: produto.imagens[0].arquivo
      });
    }
    gravarSacola();
    renderSacola();
    abrirSacola();
    mostrar("Peça adicionada à sacola.", true);
  });

  document.getElementById("favoritar").addEventListener("click", function () {
    if (!usuario) { location.href = "/entrar.html?voltar=/peca/" + slug; return; }
    Loja.favoritar(produto.id).then(function (r) {
      favoritado = r.favoritado;
      pintarFavorito();
    });
  });

  function pintarFavorito() {
    var b = document.getElementById("favoritar");
    b.setAttribute("aria-pressed", String(favoritado));
    b.querySelector("span").textContent = favoritado ? "Favoritada" : "Favoritar";
    b.querySelector("svg").setAttribute("fill", favoritado ? "currentColor" : "none");
  }

  /* ---------------------------------------------------------------- frete */

  document.getElementById("calc-frete").addEventListener("click", function () {
    var campo = document.getElementById("cep");
    var saida = document.getElementById("frete-resultado");
    var botao = document.getElementById("calc-frete");
    var cep = campo.value.replace(/\D/g, "");
    var qtdAtual = qtd;

    if (cep.length !== 8) {
      saida.textContent = "Digite os 8 números do CEP.";
      campo.focus();
      return;
    }

    botao.disabled = true;
    botao.textContent = "Calculando…";
    saida.textContent = "";

    Loja.api("/frete", { method: "POST", corpo: { cep: cep, subtotal: produto.preco_min * qtdAtual } })
      .then(function (r) {
        var prazo = r.prazo_min + " a " + r.prazo_max + " dias úteis";
        saida.innerHTML = r.gratis
          ? "<strong>Frete grátis</strong> para " + r.cidade + "/" + r.uf + " · " + r.transportadora + " · " + prazo
          : r.transportadora + " para " + r.cidade + "/" + r.uf + ": <strong>" + reais(r.valor) + "</strong> · " + prazo;
        if (r.gratis) saida.classList.add("gratis");
      })
      .catch(function (erro) {
        saida.textContent = erro.message;
      })
      .finally(function () {
        botao.disabled = false;
        botao.textContent = "Calcular";
      });
  });

  document.getElementById("cep").addEventListener("input", function (e) {
    var v = e.target.value.replace(/\D/g, "").slice(0, 8);
    e.target.value = v.length > 5 ? v.slice(0, 5) + "-" + v.slice(5) : v;
  });

  document.getElementById("cep").addEventListener("keydown", function (e) {
    if (e.key === "Enter") { e.preventDefault(); document.getElementById("calc-frete").click(); }
  });

  /* ---------------------------------------------------------- avaliações */

  function montarAvaliacoes() {
    var lista = document.getElementById("aval-lista");
    var secao = document.getElementById("avaliacoes-lista");
    var aprovadas = dados.avaliacoes || [];
    if (!aprovadas.length) {
      secao.hidden = true;
      return;
    }
    secao.hidden = false;
    lista.innerHTML = aprovadas.map(function (a) {
      return '<article class="aval-item"><div class="aval-topo"><span class="estrelas-botao">' +
        Loja.estrelas(a.nota) + "</span><strong>" + a.autor + "</strong></div>" +
        (a.texto ? "<p>" + a.texto + "</p>" : "") + "</article>";
    }).join("");
  }

  /* ------------------------------------------------------- relacionados */

  function montarRelacionados() {
    var lista = document.getElementById("rel-lista");
    var secao = document.getElementById("relacionados");
    if (!dados.relacionados.length) {
      secao.hidden = true;
      return;
    }
    secao.hidden = false;
    lista.innerHTML = dados.relacionados.map(function (p) {
      var capa = p.imagens[0];
      return '<li class="rel-item"><a href="/peca/' + p.slug + '">' +
        (capa ? '<img src="' + capa.arquivo + '" alt="' + p.nome + '" loading="lazy">' : "") +
        "<h3>" + p.nome + "</h3><p>" + reais(p.preco_min) + "</p></a></li>";
    }).join("");
  }

  /* --------------------------------------------------------------- sacola */

  var painel = document.getElementById("painel-sacola");
  var overlay = document.getElementById("overlay");

  function abrirSacola() {
    painel.classList.add("aberto");
    painel.setAttribute("aria-hidden", "false");
    overlay.hidden = false;
    document.body.classList.add("travado");
  }

  function fecharSacola() {
    painel.classList.remove("aberto");
    painel.setAttribute("aria-hidden", "true");
    overlay.hidden = true;
    document.body.classList.remove("travado");
  }

  document.getElementById("abrir-sacola").addEventListener("click", abrirSacola);
  document.querySelectorAll("[data-fechar]").forEach(function (b) {
    b.addEventListener("click", fecharSacola);
  });
  overlay.addEventListener("click", fecharSacola);
  document.addEventListener("keydown", function (e) { if (e.key === "Escape") fecharSacola(); });

  function renderSacola() {
    enriquecerSacola();
    var caixa = document.getElementById("sacola-itens");
    var total = 0;
    if (!sacola.length) {
      caixa.innerHTML = '<p class="sacola-vazia">Sacola vazia.</p>';
    } else {
      caixa.innerHTML = sacola.map(function (i, n) {
        total += (i.preco || 0) * i.qtd;
        return '<article class="item-sacola"><img src="' + (i.foto || "") + '" alt="">' +
          "<div><h3>" + (i.nome || "Peça") + "</h3><p>" + reais(i.preco || 0) + " · " + (i.cor || "Cru natural") +
          (i.medida ? " · " + i.medida : "") + "</p>" +
          '<span class="qtd">' + i.qtd + "x</span></div>" +
          '<button type="button" class="remover" data-tirar="' + n + '">remover</button></article>';
      }).join("");
      caixa.querySelectorAll("[data-tirar]").forEach(function (b) {
        b.addEventListener("click", function () {
          sacola.splice(Number(b.dataset.tirar), 1);
          gravarSacola();
          renderSacola();
        });
      });
    }
    document.getElementById("sacola-total").textContent = reais(total);
    var qtdTotal = sacola.reduce(function (t, i) { return t + i.qtd; }, 0);
    var contador = document.getElementById("sacola-count");
    contador.textContent = String(qtdTotal);
    contador.hidden = qtdTotal === 0;

    var finalizar = document.getElementById("finalizar");
    if (!sacola.length) {
      finalizar.href = Loja.linkWhats(dados.config.whatsapp, "Oi! Quero fazer uma encomenda.");
    } else {
      var linhas = sacola.map(function (i) {
        return "• " + i.qtd + "x " + (i.nome || "Peça id " + i.id) + (i.cor ? " (" + i.cor : "") +
          (i.medida ? ", " + i.medida : "") + (i.cor ? ")" : "");
      }).join("\n");
      finalizar.href = Loja.linkWhats(dados.config.whatsapp, "Oi! Quero encomendar:\n" + linhas);
      finalizar.target = "_blank";
      finalizar.rel = "noopener";
    }
  }

  window.addEventListener("storage", function (e) {
    if (e.key !== CHAVE_SACOLA) return;
    lerSacola();
    renderSacola();
  });
})();
