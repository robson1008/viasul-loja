/* ==========================================================================
   Viasul — vitrine, filtros, sacola, favoritos e avaliações
   Os produtos vêm da API (/api/catalogo).
   ========================================================================== */
(function () {
  "use strict";

  var sacola = [];
  var favoritos = new Set();

  var STORAGE = { sacola: "casacroche_sacola", favoritos: "casacroche_favoritos" };

  function carregarStorage() {
    try {
      var s = localStorage.getItem(STORAGE.sacola);
      if (s) sacola = JSON.parse(s) || [];
    } catch (e) { sacola = []; }
    try {
      var f = localStorage.getItem(STORAGE.favoritos);
      if (f) favoritos = new Set(JSON.parse(f) || []);
    } catch (e) { favoritos = new Set(); }
  }

  function salvarSacola() {
    try { localStorage.setItem(STORAGE.sacola, JSON.stringify(sacola)); } catch (e) {}
  }

  function salvarFavoritos() {
    try { localStorage.setItem(STORAGE.favoritos, JSON.stringify(Array.from(favoritos))); } catch (e) {}
  }
  var catalogo = null;
  var usuario = null;

  var lista = document.getElementById("lista-produtos");
  var contagem = document.getElementById("contagem");
  var vazio = document.getElementById("resultado-vazio");
  var ativos = document.getElementById("filtros-ativos");
  var ordenar = document.getElementById("ordenar");
  var busca = document.getElementById("busca");
  var termo = "";
  var observador = null;
  var reduzido = matchMedia("(prefers-reduced-motion: reduce)").matches;
  var categorias = [];
  var preco = "todos";
  var soNovidades = false;

  var nomesCat = { bolsas: "Bolsas", mesa: "Mesa & cozinha", decoracao: "Decoração", kits: "Kits presente" };
  var nomesPreco = { "0-99": "Até R$ 99", "100-149": "R$ 100 a 149", "150-999": "Acima de R$ 150" };

  /* ------------------------------------------------------------------------
     Header e sessão
     ------------------------------------------------------------------------ */

  function montarHeader() {
    var acoes = document.querySelector(".header-actions");
    if (!acoes) return;
    var antigo = document.getElementById("area-conta");
    if (antigo) antigo.remove();

    var bloco = document.createElement("div");
    bloco.id = "area-conta";
    bloco.className = "area-conta";

    if (usuario) {
      bloco.innerHTML =
        '<a class="header-link" href="/conta.html">' + (usuario.nome || "Minha conta") + "</a>" +
        (usuario.papel === "admin" ? '<a class="header-link" href="/admin.html">Painel</a>' : "");
    } else {
      bloco.innerHTML = '<a class="header-link" href="/entrar.html">Entrar</a>';
    }
    acoes.insertBefore(bloco, acoes.firstChild);
  }

  function atualizarConta() {
    return Loja.api("/eu").then(function (r) {
      usuario = r.usuario || null;
      montarHeader();
      if (!usuario) favoritos = new Set();
    }).catch(function () {});
  }

  /* ------------------------------------------------------------------------
     Render da vitrine
     ------------------------------------------------------------------------ */

  function card(produto, visitado) {
    var capa = produto.imagens[0];
    if (!capa) return "";
    var selo = produto.selo ? '<span class="tag">' + produto.selo + '</span>' : "";
    return (
      '<li class="produto" data-id="' + produto.id + '" data-categoria="' + produto.categoria +
      '" data-preco="' + produto.preco_min + '" data-novidade="' + (produto.novidade ? 1 : 0) +
      '" data-visitas="' + produto.visitas + '" data-nota="' + produto.nota + '" data-votos="' + produto.votos +
      '" data-estoque="' + produto.estoque + '">' +
      '<a class="ver-similares" href="/peca/' + produto.slug + '">Ver similares</a>' +
      '<div class="produto-media">' +
      '<a class="produto-link" href="/peca/' + produto.slug + '" aria-label="' + produto.nome + '">' +
      '<img src="' + capa.arquivo + '" alt="' + (capa.alt || produto.nome) + '" loading="lazy"></a>' +
      '<button class="fav" type="button" aria-pressed="' + (favoritos.has(produto.id) ? "true" : "false") +
      '" aria-label="Favoritar ' + produto.nome + '"><svg viewBox="0 0 24 24" width="19" height="19" fill="none" stroke="currentColor" stroke-width="1.7" aria-hidden="true"><path d="M12 20s-7-4.35-7-9a4 4 0 0 1 7-2.65A4 4 0 0 1 19 11c0 4.65-7 9-7 9Z"/></svg></button>' +
      selo +
      '<button class="share" type="button" aria-haspopup="true" aria-expanded="false" data-compartilhar="' + produto.nome + '" aria-label="Compartilhar ' + produto.nome + '"><svg viewBox="0 0 24 24" width="19" height="19" fill="none" stroke="currentColor" stroke-width="1.7" aria-hidden="true"><circle cx="18" cy="5.5" r="2.6"/><circle cx="6" cy="12" r="2.6"/><circle cx="18" cy="18.5" r="2.6"/><path d="m8.4 10.7 7.2-3.9M8.4 13.3l7.2 3.9"/></svg></button>' +
      '<button class="quickadd" type="button" data-id="' + produto.id + '"' +
      (produto.estoque <= 0 ? " disabled" : "") + ">" +
      (produto.estoque <= 0 ? "Esgotado" : "Adicionar à sacola") + "</button>" +
      "</div>" +
      '<div class="produto-info">' +
      '<h3><a href="/peca/' + produto.slug + '">' + produto.nome + "</a></h3>" +
      '<p class="avaliacao"><span class="estrelas" role="group" aria-label="Dar nota para esta peça"></span> ' +
      "<b>" + produto.nota.toFixed(1).replace(".", ",") + "</b> " +
      '<a href="#depoimentos">(' + produto.votos + " avaliações)</a></p>" +
      '<p class="preco"><small>a partir de</small> ' + Loja.reais(produto.preco_min) + "</p>" +
      '<p class="parcela">' + Loja.parcelas(produto.preco_min) + "</p>" +
      '<p class="disponibilidade">' + (produto.estoque > 0
        ? produto.estoque <= 3 ? "Últimas " + produto.estoque + " unidades" : "Disponível · " + produto.estoque + " unidades"
        : "Sem estoque no momento") + "</p>" +
      '<a class="produto-wa" data-wa data-id="' + produto.id + '" href="#">Pedir no WhatsApp</a>' +
      "</div></li>"
    );
  }

  function estrelasNoCard(linha, produto) {
    var grupo = linha.querySelector(".estrelas");
    grupo.innerHTML = "";
    for (var i = 1; i <= 5; i++) {
      var b = document.createElement("button");
      b.type = "button";
      b.className = "estrela" + (i <= Math.round(produto.nota) ? " cheia" : "");
      b.textContent = "★";
      b.setAttribute("aria-label", "Dar nota " + i + " de 5");
      b.addEventListener("click", (function (valor) {
        return function () { votar(produto, valor, linha); };
      })(i));
      grupo.appendChild(b);
    }
  }

  function votar(produto, nota, linha) {
    Loja.avaliar({ produto_id: produto.id, nota: nota }).then(function (r) {
      produto.nota = r.nota;
      produto.votos = r.votos;
      var cardEl = linha.closest(".produto");
      cardEl.dataset.nota = r.nota;
      cardEl.dataset.votos = r.votos;
      linha.querySelector("b").textContent = r.nota.toFixed(1).replace(".", ",");
      var link = linha.querySelector("a");
      link.textContent = "obrigada pela nota!";
      setTimeout(function () { link.textContent = "(" + r.votos + " avaliações)"; }, 2600);
      linha.querySelectorAll(".estrela").forEach(function (b, i) {
        b.classList.toggle("cheia", i < Math.round(r.nota));
      });
    }).catch(function (erro) {
      if (erro.status === 401) {
        location.href = "/entrar.html?voltar=/";
        return;
      }
      var link = linha.querySelector("a");
      link.textContent = erro.message;
    });
  }

  function preencher(listaProdutos) {
    lista.innerHTML = listaProdutos.map(function (p) { return card(p, false); }).join("");
    lista.setAttribute("aria-busy", "false");
    var novos = lista.querySelectorAll(".produto");
    novos.forEach(function (el, i) {
      el.classList.add("reveal");
      el.style.setProperty("--atraso", (i % 4) * 0.06 + "s");
    });

    if (reduzido || !("IntersectionObserver" in window)) {
      novos.forEach(function (el) { el.classList.add("visivel"); });
      return;
    }

    if (!observador) {
      observador = new IntersectionObserver(function (entradas) {
        entradas.forEach(function (entrada) {
          if (entrada.isIntersecting) {
            entrada.target.classList.add("visivel");
            observador.unobserve(entrada.target);
          }
        });
      }, { rootMargin: "0px 0px -6% 0px", threshold: 0.06 });
    }

    novos.forEach(function (el) { observador.observe(el); });

    lista.querySelectorAll(".produto").forEach(function (cardEl) {
      var produto = catalogo.produtos.find(function (p) { return String(p.id) === cardEl.dataset.id; });
      if (!produto) return;
      estrelasNoCard(cardEl.querySelector(".avaliacao"), produto);
      cardEl.querySelector(".produto-wa").href = Loja.linkWhats(
        catalogo.config.whatsapp,
        'Oi! Vi a peça "' + produto.nome + '" no site e quero saber mais sobre cor, prazo e valor.'
      );
      cardEl.querySelector(".produto-wa").target = "_blank";
    });
  }

  /* ------------------------------------------------------------------------
     Filtros
     ------------------------------------------------------------------------ */

  function precoNoIntervalo(valor) {
    if (preco === "todos") return true;
    var p = preco.split("-");
    return valor >= Number(p[0]) && valor <= Number(p[1]);
  }

  function aplicar() {
    var visiveis = 0;
    var cards = lista.querySelectorAll(".produto");

    cards.forEach(function (p) {
      var valor = Number(p.dataset.preco);
      var ok = true;
      if (categorias.length && categorias.indexOf(p.dataset.categoria) === -1) ok = false;
      if (!precoNoIntervalo(valor)) ok = false;
      if (soNovidades && p.dataset.novidade !== "1") ok = false;
      if (termo && p.textContent.toLowerCase().indexOf(termo) === -1) ok = false;
      p.hidden = !ok;
      if (ok) visiveis++;
    });

    contagem.textContent = String(visiveis);
    vazio.hidden = visiveis !== 0;

    ativos.innerHTML = "";
    var tem = categorias.length || preco !== "todos" || soNovidades;
    ativos.hidden = !tem;
    if (tem) {
      categorias.forEach(function (cat) {
        ativos.appendChild(chip(nomesCat[cat], function () {
          categorias = categorias.filter(function (c) { return c !== cat; });
          document.querySelectorAll('[data-filtro-cat][value="' + cat + '"]').forEach(function (i) { i.checked = false; });
          aplicar();
        }));
      });
      if (preco !== "todos") {
        ativos.appendChild(chip(nomesPreco[preco], function () {
          preco = "todos";
          var r = document.querySelector('[data-filtro-preco][value="todos"]');
          if (r) r.checked = true;
          aplicar();
        }));
      }
      if (soNovidades) {
        ativos.appendChild(chip("Lançamentos", function () {
          soNovidades = false;
          document.querySelectorAll("[data-filtro-novo]").forEach(function (i) { i.checked = false; });
          aplicar();
        }));
      }
      var limpar = document.createElement("button");
      limpar.type = "button";
      limpar.className = "chip-limpar";
      limpar.textContent = "Limpar tudo";
      limpar.addEventListener("click", limparTudo);
      ativos.appendChild(limpar);
    }
  }

  function chip(texto, remover) {
    var c = document.createElement("span");
    c.className = "chip";
    c.textContent = texto;
    var x = document.createElement("button");
    x.type = "button";
    x.setAttribute("aria-label", "Remover filtro " + texto);
    x.textContent = "✕";
    x.addEventListener("click", remover);
    c.appendChild(x);
    return c;
  }

  function limparTudo() {
    categorias = [];
    preco = "todos";
    soNovidades = false;
    termo = "";
    busca.value = "";
    document.querySelectorAll("[data-filtro-cat], [data-filtro-novo]").forEach(function (i) { i.checked = false; });
    var r = document.querySelector('[data-filtro-preco][value="todos"]');
    if (r) r.checked = true;
    ordenar.value = "destaque";
    preencher(catalogo.produtos);
    aplicar();
  }

  document.querySelectorAll("[data-filtro-cat]").forEach(function (i) {
    i.addEventListener("change", function () {
      categorias = Array.prototype.slice.call(document.querySelectorAll("[data-filtro-cat]:checked"))
        .map(function (c) { return c.value; });
      aplicar();
    });
  });

  document.querySelectorAll("[data-filtro-preco]").forEach(function (i) {
    i.addEventListener("change", function () { preco = i.value; aplicar(); });
  });

  document.querySelectorAll("[data-filtro-novo]").forEach(function (i) {
    i.addEventListener("change", function () { soNovidades = i.checked; aplicar(); });
  });

  document.getElementById("limpar-filtros").addEventListener("click", limparTudo);
  document.getElementById("limpar-tudo").addEventListener("click", limparTudo);

  ordenar.addEventListener("change", function () {
    var cards = Array.prototype.slice.call(lista.querySelectorAll(".produto"));
    var ordem = ordenar.value;
    cards.sort(function (a, b) {
      if (ordem === "menor") return Number(a.dataset.preco) - Number(b.dataset.preco);
      if (ordem === "maior") return Number(b.dataset.preco) - Number(a.dataset.preco);
      if (ordem === "novidades") return Number(b.dataset.novidade) - Number(a.dataset.novidade);
      return Number(b.dataset.visitas) - Number(a.dataset.visitas);
    });
    cards.forEach(function (c) { lista.appendChild(c); });
  });

  busca.addEventListener("input", function () {
    termo = busca.value.trim().toLowerCase();
    aplicar();
  });

  document.getElementById("busca-form").addEventListener("submit", function (e) {
    e.preventDefault();
    location.hash = "#vitrine";
  });

  document.querySelectorAll("[data-categoria-link]").forEach(function (a) {
    a.addEventListener("click", function () {
      var cat = a.getAttribute("data-categoria-link");
      limparTudo();
      categorias = [cat];
      document.querySelectorAll('[data-filtro-cat][value="' + cat + '"]').forEach(function (i) { i.checked = true; });
      aplicar();
    });
  });

  /* ------------------------------------------------------------------------
     Sacola
     ------------------------------------------------------------------------ */

  var itensSacola = document.getElementById("sacola-itens");
  var totalSacola = document.getElementById("sacola-total");
  var countSacola = document.getElementById("sacola-count");
  var finalizar = document.getElementById("finalizar");

  function mostrar(texto) {
    var overlay = document.getElementById("overlay");
    if (overlay) { /* sem toast proprio: usa o painel */ }
    console.info(texto);
  }

  function renderSacola() {
    itensSacola.innerHTML = "";
    salvarSacola();

    if (!sacola.length) {
      itensSacola.innerHTML =
        '<p class="sacola-vazia">Sua sacola está vazia. Escolha uma peça na vitrine e adicione para pedir.</p>';
    } else {
      sacola.forEach(function (item) {
        var produto = catalogo.produtos.find(function (p) { return p.id === item.id; });
        if (!produto) return;
        var el = document.createElement("article");
        el.className = "item-sacola";
        el.innerHTML =
          '<img src="' + produto.imagens[0].arquivo + '" alt="">' +
          "<div><h3>" + produto.nome + "</h3><p>" + Loja.reais(produto.preco_min) + "</p>" +
          '<span class="qtd"><button type="button" aria-label="Diminuir" data-menos>−</button>' + item.qtd +
          '<button type="button" aria-label="Aumentar" data-mais>+</button></span></div>' +
          '<button type="button" class="remover" data-remover>remover</button>';
        el.querySelector("[data-mais]").addEventListener("click", function () { item.qtd++; renderSacola(); });
        el.querySelector("[data-menos]").addEventListener("click", function () {
          item.qtd--;
          if (item.qtd <= 0) sacola = sacola.filter(function (i) { return i !== item; });
          renderSacola();
        });
        el.querySelector("[data-remover]").addEventListener("click", function () {
          sacola = sacola.filter(function (i) { return i !== item; });
          renderSacola();
        });
        itensSacola.appendChild(el);
      });
    }

    var qtd = sacola.reduce(function (t, i) { return t + i.qtd; }, 0);
    var valor = sacola.reduce(function (t, i) {
      var produto = catalogo.produtos.find(function (p) { return p.id === i.id; });
      return t + (produto ? produto.preco_min * i.qtd : 0);
    }, 0);

    countSacola.textContent = String(qtd);
    countSacola.hidden = qtd === 0;
    totalSacola.textContent = Loja.reais(valor);
    finalizar.textContent = sacola.length ? "Finalizar no WhatsApp" : "Falar no WhatsApp";
  }

  lista.addEventListener("click", function (e) {
    var add = e.target.closest(".quickadd");
    if (!add) return;
    var id = Number(add.dataset.id);
    var produto = catalogo.produtos.find(function (p) { return p.id === id; });
    if (!produto || produto.estoque <= 0) return;
    var existente = sacola.find(function (i) { return i.id === id; });
    var jaTem = existente ? existente.qtd : 0;
    if (jaTem >= produto.estoque) {
      mostrar("Só temos " + produto.estoque + " dessa peça.");
      return;
    }
    if (existente) existente.qtd++;
    else sacola.push({ id: id, qtd: 1 });
    renderSacola();
    abrirPainel("sacola");
  });

  finalizar.addEventListener("click", function (e) {
    e.preventDefault();
    if (!sacola.length) {
      window.open(Loja.linkWhats(catalogo.config.whatsapp, "Oi! Vim pelo site e quero fazer uma encomenda."), "_blank");
      return;
    }
    var itens = sacola.map(function (i) {
      var produto = catalogo.produtos.find(function (p) { return p.id === i.id; });
      return { id: i.id, nome: produto ? produto.nome : "", qtd: i.qtd };
    });
    Loja.pedir({ itens: itens }).then(function (r) {
      window.open(r.link, "_blank");
    }).catch(function (erro) {
      if (erro.status === 401) { location.href = "/entrar.html?voltar=/"; return; }
      if (erro.campo) { location.href = "/entrar.html?voltar=/"; return; }
      alert(erro.message);
    });
  });

  /* ------------------------------------------------------------------------
     Favoritos
     ------------------------------------------------------------------------ */

  var itensFav = document.getElementById("favoritos-itens");
  var countFav = document.getElementById("fav-count");

  function renderFavoritos() {
    itensFav.innerHTML = "";
    salvarFavoritos();
    var ids = Array.from(favoritos);
    if (!ids.length) {
      itensFav.innerHTML =
        '<p class="favoritos-vazia">Você ainda não favoritou peças. Toque no coração para guardar aqui.</p>';
    } else {
      ids.forEach(function (id) {
        var produto = catalogo.produtos.find(function (p) { return p.id === id; });
        if (!produto) return;
        var el = document.createElement("article");
        el.className = "item-fav";
        el.innerHTML =
          '<img src="' + produto.imagens[0].arquivo + '" alt="">' +
          "<div><h3>" + produto.nome + "</h3><p>" + Loja.reais(produto.preco_min) + "</p></div>" +
          '<button type="button" class="remover" data-tirar>remover</button>';
        el.querySelector("[data-tirar]").addEventListener("click", function () { alternarFavorito(produto.id); });
        itensFav.appendChild(el);
      });
    }
    countFav.textContent = String(ids.length);
    countFav.hidden = ids.length === 0;
  }

  function alternarFavorito(id) {
    if (!usuario) {
      location.href = "/entrar.html?voltar=/";
      return;
    }
    Loja.favoritar(id).then(function (r) {
      if (r.favoritado) favoritos.add(id);
      else favoritos.delete(id);
      var coracao = lista.querySelector('.produto[data-id="' + id + '"] .fav');
      if (coracao) coracao.setAttribute("aria-pressed", r.favoritado ? "true" : "false");
      renderFavoritos();
    });
  }

  lista.addEventListener("click", function (e) {
    var coracao = e.target.closest(".fav");
    if (!coracao) return;
    alternarFavorito(Number(coracao.closest(".produto").dataset.id));
  });

  /* ------------------------------------------------------------------------
     Compartilhar
     ------------------------------------------------------------------------ */

  var menuShare = null;

  function fecharShare() {
    if (menuShare) { menuShare.remove(); menuShare = null; }
    document.querySelectorAll(".share[aria-expanded='true']").forEach(function (b) {
      b.setAttribute("aria-expanded", "false");
    });
  }

  lista.addEventListener("click", function (e) {
    var b = e.target.closest(".share");
    if (!b) return;
    e.stopPropagation();
    var cardEl = b.closest(".produto");
    var produto = catalogo.produtos.find(function (p) { return String(p.id) === cardEl.dataset.id; });
    if (!produto) return;

    var jaAberto = menuShare && menuShare.closest(".produto") === cardEl;
    fecharShare();
    if (jaAberto) return;

    var url = location.origin + "/?peca=" + produto.slug + "#vitrine";
    var texto = encodeURIComponent(produto.nome + " — Viasul");

    var menu = document.createElement("div");
    menu.className = "share-menu";
    menu.setAttribute("role", "menu");
    menu.innerHTML =
      '<a role="menuitem" target="_blank" rel="noopener" href="https://wa.me/?text=' + texto + "%20" + encodeURIComponent(url) + '">WhatsApp</a>' +
      '<a role="menuitem" target="_blank" rel="noopener" href="https://www.facebook.com/sharer/sharer.php?u=' + encodeURIComponent(url) + '">Facebook</a>' +
      '<a role="menuitem" target="_blank" rel="noopener" href="https://twitter.com/intent/tweet?text=' + texto + "&url=" + encodeURIComponent(url) + '">X</a>' +
      '<a role="menuitem" target="_blank" rel="noopener" href="https://pinterest.com/pin/create/button/?url=' + encodeURIComponent(url) + "&description=" + texto + '">Pinterest</a>' +
      '<button type="button" role="menuitem">Copiar link</button>';

    menu.querySelector("button").addEventListener("click", function () {
      if (navigator.clipboard) navigator.clipboard.writeText(produto.nome + " — " + url);
      b.classList.add("copiado");
      setTimeout(function () { b.classList.remove("copiado"); }, 1800);
      fecharShare();
    });

    cardEl.querySelector(".produto-media").appendChild(menu);
    menuShare = menu;
    b.setAttribute("aria-expanded", "true");
    menu.querySelector("a").focus();
  });

  document.addEventListener("click", function (e) {
    if (!e.target.closest(".share-menu") && !e.target.closest(".share")) fecharShare();
  });

  /* brilho que acompanha o ponteiro nos cards (delegado, leve) */
  if (matchMedia("(hover: hover)").matches) {
    lista.addEventListener("pointermove", function (e) {
      var midia = e.target.closest(".produto-media");
      if (!midia) return;
      var caixa = midia.getBoundingClientRect();
      midia.style.setProperty("--mx", ((e.clientX - caixa.left) / caixa.width) * 100 + "%");
      midia.style.setProperty("--my", ((e.clientY - caixa.top) / caixa.height) * 100 + "%");
    }, { passive: true });
  }

  /* ------------------------------------------------------------------------
     Painéis
     ------------------------------------------------------------------------ */

  var overlay = document.getElementById("overlay");
  var paineis = {
    filtros: document.getElementById("painel-filtros"),
    sacola: document.getElementById("painel-sacola"),
    favoritos: document.getElementById("painel-favoritos")
  };
  var aberto = null;
  var focoAntes = null;

  function abrirPainel(nome) {
    if (aberto) fecharPainel(false);
    focoAntes = document.activeElement;
    aberto = nome;
    paineis[nome].classList.add("aberto");
    paineis[nome].setAttribute("aria-hidden", "false");
    overlay.hidden = false;
    document.body.classList.add("travado");
    var alvo = paineis[nome].querySelector("button, a, input");
    if (alvo) alvo.focus();
  }

  function fecharPainel(restaurar) {
    if (!aberto) return;
    paineis[aberto].classList.remove("aberto");
    paineis[aberto].setAttribute("aria-hidden", "true");
    overlay.hidden = true;
    document.body.classList.remove("travado");
    aberto = null;
    if (restaurar !== false && focoAntes) focoAntes.focus();
  }

  document.querySelectorAll("[data-fechar]").forEach(function (b) {
    b.addEventListener("click", function () { fecharPainel(); });
  });
  overlay.addEventListener("click", function () { fecharPainel(); });
  document.addEventListener("keydown", function (e) {
    if (e.key === "Escape") { fecharPainel(); fecharShare(); }
  });

  document.getElementById("abrir-filtros").addEventListener("click", function () { abrirPainel("filtros"); });
  document.getElementById("abrir-sacola").addEventListener("click", function () { abrirPainel("sacola"); });
  document.getElementById("abrir-favoritos").addEventListener("click", function () {
    if (!usuario) { location.href = "/entrar.html?voltar=/"; return; }
    abrirPainel("favoritos");
  });

  /* ------------------------------------------------------------------------
     Campanhas
     ------------------------------------------------------------------------ */


  function swipe(zona, aoEsquerda, aoDireita) {
    var x0 = 0, t0 = 0;
    zona.addEventListener("touchstart", function (e) {
      x0 = e.changedTouches[0].clientX; t0 = Date.now();
    }, { passive: true });
    zona.addEventListener("touchend", function (e) {
      var dx = e.changedTouches[0].clientX - x0;
      if (Math.abs(dx) > 40 && Date.now() - t0 < 400) {
        if (dx < 0) aoEsquerda(); else aoDireita();
      }
    }, { passive: true });
  }

  function montarCampanhas(campanhas) {
    var track = document.getElementById("carrossel-track");
    var dots = document.getElementById("carrossel-dots");
    track.innerHTML = campanhas.map(function (c, i) {
      return '<li class="anuncio" aria-roledescription="slide" aria-label="' + (i + 1) + " de " + campanhas.length + '">' +
        '<a href="' + c.destino + '">' +
        '<img src="' + c.imagem + '" alt="' + c.titulo + '" loading="lazy">' +
        '<span class="anuncio-txt"><small>' + c.rotulo + "</small><strong>" + c.titulo + "</strong><em>" + c.chamada + "</em>" +
        (c.nota ? '<span class="anuncio-nota" aria-hidden="true">★★★★★ ' + Number(c.nota).toFixed(1).replace(".", ",") + " (62)</span>" : "") +
        "</span></a></li>";
    }).join("");

    var slides = Array.prototype.slice.call(track.children);
    var atual = 0;
    var timer = null;

    slides.forEach(function (_, i) {
      var d = document.createElement("button");
      d.type = "button";
      d.setAttribute("role", "tab");
      d.setAttribute("aria-label", "Ir para o anúncio " + (i + 1));
      d.addEventListener("click", function () { ir(i); reiniciar(); });
      dots.appendChild(d);
    });

    function ir(i) {
      atual = (i + slides.length) % slides.length;
      track.style.transform = "translateX(-" + atual * 100 + "%)";
      slides.forEach(function (s, n) { s.classList.toggle("ativo", n === atual); });
      Array.prototype.forEach.call(dots.children, function (d, n) {
        d.setAttribute("aria-selected", String(n === atual));
      });
    }

    function reiniciar() {
      clearInterval(timer);
      if (!reduzido) timer = setInterval(function () { ir(atual + 1); }, 2000);
    }

    document.getElementById("carrossel-prev").addEventListener("click", function () { ir(atual - 1); reiniciar(); });
    document.getElementById("carrossel-next").addEventListener("click", function () { ir(atual + 1); reiniciar(); });

    var zona = document.getElementById("carrossel");
    zona.addEventListener("mouseenter", function () { clearInterval(timer); });
    zona.addEventListener("mouseleave", reiniciar);
    zona.addEventListener("focusin", function () { clearInterval(timer); });
    zona.addEventListener("focusout", reiniciar);
    swipe(zona, function () { ir(atual + 1); reiniciar(); }, function () { ir(atual - 1); reiniciar(); });

    ir(0);
    reiniciar();
  }

  /* ------------------------------------------------------------------------
     Depoimentos e avaliações
     ------------------------------------------------------------------------ */

  // Depoimentos curados: usados enquanto o banco não tiver avaliações com texto.
  var DEPOIMENTOS = [
    { autor: "Luana M.", local: "Belo Horizonte, MG", peca: "Bolsa Stitch Terracota", nota: 5,
      texto: "Usei a bolsa terracota no casamento de uma amiga e recebi elogio o dia inteiro. Firme, caprichada e na cor exata que combinei no WhatsApp." },
    { autor: "Marina T.", local: "Curitiba, PR", peca: "Kit Café da Manhã", nota: 5,
      texto: "Presenteei o consultório com os kits: negociação tranquila, prazo cumprido e qualidade que se vê de perto. Já estou no segundo pedido." }
  ];

  function montarAvaliacoes(avaliacoes) {
    var grade = document.querySelector(".depo-grid");
    if (!grade) return;

    // só entram avaliações que realmente têm texto
    var aprovadas = avaliacoes.filter(function (a) { return (a.texto || "").trim(); }).slice(0, 3);

    if (!aprovadas.length) {
      grade.dataset.qtd = String(DEPOIMENTOS.length);
      grade.innerHTML = DEPOIMENTOS.map(function (d) {
        return '<figure class="depo-card">' +
          '<div class="estrelas" role="img" aria-label="' + d.nota + ' de 5 estrelas">' + Loja.estrelas(d.nota) + '</div>' +
          '<blockquote><p>' + d.texto + '</p></blockquote>' +
          '<figcaption><span class="depo-autor"><span class="depo-avatar" aria-hidden="true">' + d.autor.charAt(0) + '</span>' +
          '<span><strong>' + d.autor + '</strong><small>' + d.local + ' · ' + d.peca + '</small></span></span></figcaption>' +
          '</figure>';
      }).join("");
      return;
    }
    grade.dataset.qtd = String(aprovadas.length);

    grade.innerHTML = aprovadas.map(function (a) {
      var produto = catalogo.produtos.find(function (p) { return p.id === a.produto_id; });
      var inicio = a.autor.charAt(0).toUpperCase();
      return '<figure class="depo-card">' +
        '<div class="estrelas" role="img" aria-label="' + a.nota + ' de 5 estrelas">' + Loja.estrelas(a.nota) + '</div>' +
        '<blockquote><p>' + a.texto + '</p></blockquote>' +
        '<figcaption><span class="depo-autor"><span class="depo-avatar" aria-hidden="true">' + inicio + '</span>' +
        '<span><strong>' + a.autor + '</strong><small>' + (produto ? produto.nome : 'Peça do ateliê') +
        ' · compra verificada</small></span></span></figcaption>' +
        '</figure>';
    }).join("");
  }

  /* ------------------------------------------------------------------------
     Novidades, mais visitados e promoções
     ------------------------------------------------------------------------ */

  function montarVisitados() {
    var track = document.getElementById("visitados-track");
    var ranking = catalogo.produtos.slice()
      .sort(function (a, b) { return b.visitas - a.visitas; })
      .slice(0, 10);
    track.innerHTML = ranking.map(function (p) {
      return '<li class="visitado"><a href="/peca/' + p.slug + '">' +
        '<img src="' + p.imagens[0].arquivo + '" alt="' + p.nome + '" loading="lazy">' +
        "<div><h4>" + p.nome + '</h4><p class="avaliacao"><span aria-hidden="true">★★★★★</span> <b>' +
        p.nota.toFixed(1).replace(".", ",") + "</b> <span>" + p.votos + " avaliações</span></p>" +
        '<p class="preco">' + Loja.reais(p.preco_min) + "</p></div></a></li>";
    }).join("");

    var pagina = 0;
    function porTela() { return innerWidth < 600 ? 2 : innerWidth < 900 ? 3 : 5; }
    function mover() {
      var maximo = Math.max(0, ranking.length - porTela());
      pagina = Math.min(pagina, maximo);
      var cardEl = track.querySelector(".visitado");
      if (!cardEl) return;
      var vao = parseFloat(getComputedStyle(track).gap) || 0;
      track.style.transform = "translateX(-" + pagina * (cardEl.getBoundingClientRect().width + vao) + "px)";
      document.getElementById("visitados-prev").disabled = pagina === 0;
      document.getElementById("visitados-next").disabled = pagina >= maximo;
    }
    document.getElementById("visitados-next").addEventListener("click", function () {
      pagina++; mover();
    });
    document.getElementById("visitados-prev").addEventListener("click", function () {
      pagina = Math.max(0, pagina - 1); mover();
    });
    swipe(document.getElementById("visitados-carrossel"),
      function () { if (pagina < ranking.length - porTela()) { pagina++; mover(); } },
      function () { if (pagina > 0) { pagina--; mover(); } });

    addEventListener("resize", mover);
    mover();
  }

  var OFERTAS = [
    { selo: "50% no segundo", tag: "Compre junto", nome: "Kit Banheiro Calmo", de: 189, por: 149, pressa: "Restam 3 kits neste lote", foto: "5264802" },
    { selo: "Edição de inverno", tag: "Mesa posta", nome: "Sousplat Duna", de: 89, por: 69, pressa: "Só até domingo", foto: "32112422" },
    { selo: "Última peça", tag: "Mostruário", nome: "Necessaire Crua", de: 139, por: 99, pressa: "Peça de mostruário, única", foto: "33207480" },
    { selo: "Leve 2, pague 1", tag: "Cozinha", nome: "Descanso Norte", de: 79, por: 59, pressa: "Compre o par e ganhe o terceiro", foto: "4554335" },
    { selo: "Frete grátis", tag: "Presente pronto", nome: "Kit Café da Manhã", de: 239, por: 199, pressa: "Frete grátis incluso", foto: "34972177" }
  ];

  function montarOfertas() {
    var track = document.getElementById("promo-track");
    track.innerHTML = OFERTAS.map(function (o) {
      return '<li class="promo-card"><a href="#vitrine"><span class="promo-selo">' + o.selo + "</span>" +
        '<img src="https://images.pexels.com/photos/' + o.foto + "/pexels-photo-" + o.foto +
        '.jpeg?auto=compress&cs=tinysrgb&w=600" alt="' + o.nome + '" loading="lazy">' +
        '<div class="promo-info"><p class="promo-tag">' + o.tag + "</p><h4>" + o.nome + "</h4>" +
        '<p class="promo-de">' + Loja.reais(o.de) + '</p><p class="promo-por">' + Loja.reais(o.por) + "</p>" +
        '<p class="promo-parcela">ou ' + Loja.parcelas(o.por) + '</p><p class="promo-pressa">' + o.pressa + "</p></div></a></li>";
    }).join("");

    var pagina = 0;
    function mover() {
      var cards = track.querySelectorAll(".promo-card");
      var maximo = Math.max(0, cards.length - 3);
      pagina = Math.min(pagina, maximo);
      var vao = parseFloat(getComputedStyle(track).gap) || 0;
      track.style.transform = "translateX(-" + pagina * (cards[0].getBoundingClientRect().width + vao) + "px)";
      document.getElementById("promo-prev").disabled = pagina === 0;
      document.getElementById("promo-next").disabled = pagina >= maximo;
    }
    document.getElementById("promo-next").addEventListener("click", function () { pagina++; mover(); });
    document.getElementById("promo-prev").addEventListener("click", function () { pagina = Math.max(0, pagina - 1); mover(); });
    swipe(document.getElementById("promo-carrossel"),
      function () { var n = track.querySelectorAll(".promo-card").length; if (pagina < Math.max(0, n - 3)) { pagina++; mover(); } },
      function () { if (pagina > 0) { pagina--; mover(); } });
    mover();
  }

  /* ------------------------------------------------------------------------
     Menu e utilidades
     ------------------------------------------------------------------------ */

  var nav = document.getElementById("nav");
  var menuBtn = document.getElementById("menu-toggle");
  menuBtn.addEventListener("click", function () {
    var abriu = nav.classList.toggle("aberto");
    menuBtn.setAttribute("aria-expanded", String(abriu));
    menuBtn.setAttribute("aria-label", abriu ? "Fechar menu" : "Abrir menu");
  });
  nav.addEventListener("click", function (e) { if (e.target.closest("a")) nav.classList.remove("aberto"); });

  function configurarLinks() {
    var cfg = catalogo.config;
    document.querySelectorAll("[data-wa]").forEach(function (a) {
      var label = a.getAttribute("data-label");
      a.href = Loja.linkWhats(cfg.whatsapp,
        label ? "Oi! Vim pelo site e quero " + label.toLowerCase() + "." : "Oi! Vim pelo site e quero uma encomenda.");
      a.target = "_blank";
      a.rel = "noopener";
    });
    document.querySelectorAll("[data-phone]").forEach(function (el) { el.textContent = cfg.telefone_exibicao; });
    var aviso = document.querySelector(".topbar p");
    if (aviso) aviso.innerHTML = "<strong>Frete grátis</strong>" + cfg.aviso_frete.replace(/^Frete grátis/i, "");
    var email = document.querySelector('a[href^="mailto:"]');
    if (email) email.href = "mailto:" + cfg.email_contato;
    if (email) email.textContent = cfg.email_contato;
    var redes = document.querySelectorAll(".nav-social, .socials a");
    redes.forEach(function (a) {
      if (a.dataset.rede && cfg[a.dataset.rede]) a.href = cfg[a.dataset.rede];
    });
  }

  /* ------------------------------------------------------------------------
     Início
     ------------------------------------------------------------------------ */

  carregarStorage();

  Loja.carregar().then(function (dados) {
    catalogo = dados;
    usuario = Loja.estado.usuario;
    montarHeader();

    if (usuario) {
      Loja.api("/conta").then(function (conta) {
        conta.favoritos.forEach(function (f) { favoritos.add(f.id); });
        salvarFavoritos();
        renderFavoritos();
        preencher(catalogo.produtos);
        aplicar();
      }).catch(function () {
        preencher(catalogo.produtos);
        aplicar();
      });
    } else {
      preencher(catalogo.produtos);
      aplicar();
    }

    if (dados.campanhas.length) montarCampanhas(dados.campanhas);
    montarAvaliacoes(dados.avaliacoes);
    montarVisitados();
    montarOfertas();
    configurarLinks();
    renderSacola();
    renderFavoritos();

    var ano = document.getElementById("ano");
    if (ano) ano.textContent = String(new Date().getFullYear());

    addEventListener("focus", atualizarConta);
    document.addEventListener("visibilitychange", function () {
      if (!document.hidden) atualizarConta();
    });
  }).catch(function (erro) {
    lista.innerHTML = '<li class="produto"><p>Não foi possível carregar a vitrine: ' + erro.message + "</p></li>";
  });
})();
