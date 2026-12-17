/* Painel do ateliê */
(function () {
  "use strict";

  var catalogo = null;
  var produtos = [];
  var editando = null;
  var produtosCache = [];

  var aviso = document.getElementById("aviso");

  function mostrar(texto, ok) {
    aviso.textContent = texto;
    aviso.className = "aviso" + (ok ? " ok" : "");
    aviso.hidden = false;
    clearTimeout(mostrar.t);
    mostrar.t = setTimeout(function () { aviso.hidden = true; }, 4500);
  }

  function ir(tela) {
    document.querySelectorAll(".admin-nav button").forEach(function (b) {
      b.classList.toggle("ativo", b.dataset.ir === tela);
    });
    document.querySelectorAll("[data-tela]").forEach(function (s) {
      s.hidden = s.dataset.tela !== tela;
    });
    location.hash = tela === "visao" ? "" : tela;
    window.scrollTo(0, 0);
  }

  document.querySelectorAll("[data-ir]").forEach(function (b) {
    b.addEventListener("click", function () {
      var alvo = b.dataset.ir;
      ir(alvo);
      if (b.dataset.novo) abrirEditor(null);
      if (alvo === "produtos") carregarProdutos();
      if (alvo === "avaliacoes") carregarAvaliacoes();
      if (alvo === "pedidos") carregarPedidos();
      if (alvo === "campanhas") carregarCampanhas();
      if (alvo === "config") carregarConfig();
      if (alvo === "visao") carregarVisao();
    });
  });

  /* ------------------------------------------------------------------ visão */

  function carregarVisao() {
    Loja.api("/admin").then(function (d) {
      var itens = [
        [d.publicados, "publicadas"], [d.rascunhos, "rascunhos"],
        [d.pendentes, "avaliações"], [d.pedidos_novos, "pedidos novos"], [d.clientes, "clientes"]
      ];
      document.getElementById("indicadores").innerHTML = itens.map(function (i) {
        return '<div class="indicador"><strong>' + i[0] + "</strong><span>" + i[1] + "</span></div>";
      }).join("");
      document.getElementById("n-aval").hidden = d.pendentes === 0;
      document.getElementById("n-aval").textContent = d.pendentes;
      document.getElementById("n-ped").hidden = d.pedidos_novos === 0;
      document.getElementById("n-ped").textContent = d.pedidos_novos;
    });

    Loja.api("/admin/pedidos").then(function (d) {
      var alvo = document.getElementById("ultimos-pedidos");
      var novos = d.pedidos.slice(0, 4);
      alvo.innerHTML = novos.length ? novos.map(function (p) {
        return '<article class="item-admin"><header><span>#' + p.id + " · " + p.nome + "</span><span>" +
          new Date(p.criado_em).toLocaleDateString("pt-BR") + "</span></header><strong>" +
          Loja.reais(p.subtotal) + "</strong></article>";
      }).join("") : '<p class="vazio-admin">Nenhum pedido ainda.</p>';
    });
  }

  /* --------------------------------------------------------------- produtos */

  function carregarProdutos() {
    Loja.api("/admin/produtos").then(function (d) {
      produtosCache = d.produtos;
      desenharTabela();
    });
  }

  function desenharTabela() {
    var termo = document.getElementById("buscar-produtos").value.trim().toLowerCase();
    var status = document.getElementById("filtro-status").value;
    var corpo = document.getElementById("corpo-produtos");

    var filtrados = produtosCache.filter(function (p) {
      if (status !== "todos" && p.status !== status) return false;
      if (termo && p.nome.toLowerCase().indexOf(termo) === -1) return false;
      return true;
    });

    if (!filtrados.length) {
      corpo.innerHTML = '<tr><td colspan="6" class="vazio-admin">Nenhuma peça nesse filtro.</td></tr>';
      return;
    }

    corpo.innerHTML = filtrados.map(function (p) {
      var foto = p.imagens[0] ? p.imagens[0].arquivo : "";
      return "<tr>" +
        '<td><div class="linha-produto">' + (foto ? '<img src="' + foto + '" alt="">' : "") +
        "<div><strong>" + p.nome + "</strong><small>" + p.slug + "</small></div></div></td>" +
        "<td>" + p.categoria + "</td>" +
        "<td>" + (p.estoque > 0 ? p.estoque : '<b class="sem-estoque">esgotado</b>') + "</td>" +
        "<td>" + Loja.reais(p.preco_min) + "</td>" +
        '<td><span class="pilula ' + p.status + '">' + p.status + "</span></td>" +
        "<td>" + p.nota.toFixed(1).replace(".", ",") + " (" + p.votos + ")</td>" +
        '<td><div class="acoes-tabela"><button type="button" data-editar="' + p.id + '">Editar</button>' +
        (p.status !== "arquivado" ? '<button type="button" data-arquivar="' + p.id + '">Arquivar</button>' : "") +
        "</div></td></tr>";
    }).join("");

    corpo.querySelectorAll("[data-editar]").forEach(function (b) {
      b.addEventListener("click", function () {
        var produto = produtosCache.find(function (p) { return p.id === Number(b.dataset.editar); });
        abrirEditor(produto);
      });
    });

    corpo.querySelectorAll("[data-arquivar]").forEach(function (b) {
      b.addEventListener("click", function () {
        if (!confirm("Arquivar essa peça? Ela sai do site.")) return;
        Loja.api("/admin/produtos/" + b.dataset.arquivar, { method: "DELETE" }).then(function () {
          mostrar("Peça arquivada.", true);
          carregarProdutos();
        });
      });
    });
  }

  document.getElementById("buscar-produtos").addEventListener("input", desenharTabela);
  document.getElementById("filtro-status").addEventListener("change", desenharTabela);
  document.getElementById("novo-produto").addEventListener("click", function () { abrirEditor(null); });

  /* ---------------------------------------------------------------- editor */

  var temporizador = null;
  var enviando = 0;

  function abrirEditor(produto) {
    editando = produto;
    ir("editor");
    document.getElementById("editor-titulo").textContent = produto ? "Editar anúncio" : "Novo anúncio";
    document.getElementById("editor-sub").textContent = produto
      ? "O que você mudar entra no site ao publicar."
      : "Preencha, suba a foto e publique. O rascunho salva sozinho.";

    document.getElementById("nome").value = produto ? produto.nome : "";
    document.getElementById("descricao").value = produto ? produto.descricao : "";
    document.getElementById("categoria").value = produto ? produto.categoria : "";
    document.getElementById("preco_min").value = produto ? String(produto.preco_min).replace(".", ",") : "";
    document.getElementById("preco_max").value = produto && produto.preco_max ? String(produto.preco_max).replace(".", ",") : "";
    document.getElementById("selo").value = produto ? produto.selo : "";
    document.getElementById("estoque").value = produto ? produto.estoque : 5;
    document.getElementById("novidade").checked = produto ? produto.novidade : false;
    document.getElementById("salvo-auto").textContent = "";
    desenharFotos(produto ? produto.imagens : []);
    atualizarPrevia();
    atualizarEstado();
  }

  function desenharFotos(imagens) {
    var alvo = document.getElementById("fotos");
    alvo.innerHTML = imagens.map(function (img, i) {
      return '<div class="foto-item' + (i === 0 ? " capa" : "") + '">' +
        '<img src="' + img.arquivo + '" alt="">' +
        '<div class="foto-acoes">' +
        (i > 0 ? '<button type="button" data-capa="' + img.id + '">capa</button>' : "") +
        '<button type="button" data-apagar="' + img.id + '">apagar</button>' +
        "</div></div>";
    }).join("");

    alvo.querySelectorAll("[data-capa]").forEach(function (b) {
      b.addEventListener("click", function () {
        Loja.api("/admin/produtos/" + editando.id + "/capa/" + b.dataset.capa, { method: "POST" }).then(recarregarEditor);
      });
    });
    alvo.querySelectorAll("[data-apagar]").forEach(function (b) {
      b.addEventListener("click", function () {
        if (!confirm("Apagar esta foto?")) return;
        Loja.api("/admin/imagens/" + b.dataset.apagar, { method: "DELETE" }).then(recarregarEditor);
      });
    });
    atualizarEstado();
  }

  function recarregarEditor() {
    return Loja.api("/admin/produtos").then(function (d) {
      var atualizado = d.produtos.find(function (p) { return p.id === editando.id; });
      if (!atualizado) return;
      editando = atualizado;
      desenharFotos(atualizado.imagens);
      atualizarPrevia();
      mostrar("Fotos atualizadas.", true);
    });
  }

  /* --- entrada de fotos: clique, arrastar e colar --- */

  var zona = document.getElementById("drop");
  var campoArquivo = document.getElementById("arquivo");

  zona.addEventListener("click", function () { campoArquivo.click(); });
  zona.addEventListener("keydown", function (e) {
    if (e.key === "Enter" || e.key === " ") { e.preventDefault(); campoArquivo.click(); }
  });

  ["dragenter", "dragover"].forEach(function (evento) {
    zona.addEventListener(evento, function (e) {
      e.preventDefault();
      zona.classList.add("ativo");
    });
  });
  ["dragleave", "drop"].forEach(function (evento) {
    zona.addEventListener(evento, function (e) {
      e.preventDefault();
      zona.classList.remove("ativo");
    });
  });
  zona.addEventListener("drop", function (e) {
    receberFotos(e.dataTransfer.files);
  });

  document.addEventListener("paste", function (e) {
    if (document.querySelector('[data-tela="editor"]').hidden) return;
    var itens = Array.from(e.clipboardData?.items || []);
    var arquivos = itens.filter(function (i) { return i.type.indexOf("image/") === 0; })
      .map(function (i) { return i.getAsFile(); }).filter(Boolean);
    if (arquivos.length) {
      e.preventDefault();
      receberFotos(arquivos);
    }
  });

  campoArquivo.addEventListener("change", function (e) {
    receberFotos(e.target.files);
    campoArquivo.value = "";
  });

  function receberFotos(lista) {
    var arquivos = Array.from(lista || []).filter(function (a) {
      return /^image\/(jpeg|png|webp|avif)$/.test(a.type);
    });
    if (!arquivos.length) {
      mostrar("Use JPG, PNG, WebP ou AVIF.");
      return;
    }
    var grandes = arquivos.filter(function (a) { return a.size > 5 * 1024 * 1024; });
    if (grandes.length) {
      mostrar(grandes.length + " foto(s) passam de 5 MB e foram ignoradas.");
      arquivos = arquivos.filter(function (a) { return a.size <= 5 * 1024 * 1024; });
      if (!arquivos.length) return;
    }

    var pronto = editando
      ? Promise.resolve()
      : Promise.reject();
    if (!editando) {
      var nome = document.getElementById("nome").value.trim();
      var categoria = document.getElementById("categoria").value;
      var preco = document.getElementById("preco_min").value.trim();
      if (!nome) {
        mostrar("Dê um nome à peça antes de subir a foto.");
        document.getElementById("nome").focus();
        return;
      }
      pronto = Loja.api("/admin/produtos", {
        method: "POST",
        corpo: { nome: nome, categoria: categoria, preco_min: preco || "1", descricao: document.getElementById("descricao").value.trim() }
      }).then(function (r) {
        editando = r.produto;
        document.getElementById("editor-titulo").textContent = "Editar anúncio";
      });
    }

    pronto.then(function () { return enviarEmFila(arquivos); });
  }

  function enviarEmFila(arquivos) {
    enviando += arquivos.length;
    atualizarEstado();

    return arquivos.reduce(function (fila, arquivo) {
      return fila.then(function () {
        var dados = new FormData();
        dados.append("foto", arquivo);
        return fetch("/api/admin/produtos/" + editando.id + "/imagem", {
          method: "POST", body: dados, credentials: "same-origin"
        }).then(function (r) {
          return r.json().then(function (d) {
            if (!r.ok) throw new Error(d.erro || "Falha no envio.");
            return d;
          });
        }).then(function () {
          enviando--;
          return Loja.api("/admin/produtos").then(function (d) {
            var atualizado = d.produtos.find(function (p) { return p.id === editando.id; });
            if (atualizado) {
              editando = atualizado;
              desenharFotos(atualizado.imagens);
              atualizarPrevia();
            }
          });
        }).catch(function (erro) {
          enviando--;
          mostrar(erro.message);
        });
      });
    }, Promise.resolve()).then(function () {
      atualizarEstado();
      if (!enviando) mostrar("Fotos enviadas.", true);
    });
  }

  /* --- prévia e validação --- */

  ["nome", "preco_min", "descricao", "selo", "estoque"].forEach(function (id) {
    var campo = document.getElementById(id);
    campo.addEventListener("input", function () {
      campo.removeAttribute("aria-invalid");
      atualizarPrevia();
      atualizarEstado();
      agendarSalvo();
    });
  });

  document.getElementById("categoria").addEventListener("change", function () {
    document.getElementById("categoria").removeAttribute("aria-invalid");
    agendarSalvo();
    atualizarEstado();
  });

  document.getElementById("novidade").addEventListener("change", agendarSalvo);

  function atualizarPrevia() {
    var nome = document.getElementById("nome").value.trim() || "Nome da peça";
    var preco = document.getElementById("preco_min").value.trim();
    var foto = editando && editando.imagens[0] ? editando.imagens[0].arquivo : "";
    var selo = document.getElementById("selo").value.trim();
    document.getElementById("previa").innerHTML =
      '<img src="' + foto + '" alt="">' +
      (selo ? '<span class="previa-selo">' + selo + "</span>" : "") +
      '<div class="previa-txt"><b>' + nome + "</b><small>a partir de " +
      (preco ? "R$ " + preco : "R$ —") + "</small></div>";
  }

  function faltando() {
    var itens = [];
    if (!editando || !editando.imagens.length) itens.push("foto");
    if (!document.getElementById("nome").value.trim()) itens.push("nome");
    if (!document.getElementById("categoria").value) itens.push("categoria");
    if (!document.getElementById("preco_min").value.trim()) itens.push("preço");
    if (!document.getElementById("estoque").value.trim()) itens.push("quantidade");
    return itens;
  }

  function atualizarEstado() {
    var estado = document.getElementById("estado-publicacao");
    var dica = document.getElementById("dica-publicacao");
    var publicar = document.getElementById("publicar");
    var despublicar = document.getElementById("despublicar");

    var publicada = editando && editando.status === "publicado";
    estado.textContent = enviando ? "Enviando foto…" : publicada ? "Publicada no site" : "Rascunho";
    estado.className = "estado" + (publicada ? " publicado" : "");

    var falta = faltando();
    dica.textContent = falta.length ? "Falta: " + falta.join(", ") + "." : "Tudo pronto para publicar.";
    publicar.disabled = falta.length > 0 || enviando > 0 || publicada;
    publicar.textContent = publicada ? "Já está no site" : "Publicar no site";
    despublicar.hidden = !publicada;
  }

  function agendarSalvo() {
    if (!editando) return;
    document.getElementById("salvo-auto").textContent = "salvando…";
    clearTimeout(temporizador);
    temporizador = setTimeout(function () { salvar("rascunho", true); }, 1200);
  }

  function dadosFormulario() {
    return {
      nome: document.getElementById("nome").value.trim(),
      descricao: document.getElementById("descricao").value.trim(),
      categoria: document.getElementById("categoria").value,
      preco_min: document.getElementById("preco_min").value.trim(),
      preco_max: document.getElementById("preco_max").value.trim(),
      selo: document.getElementById("selo").value.trim(),
      estoque: document.getElementById("estoque").value.trim(),
      novidade: document.getElementById("novidade").checked
    };
  }

  function salvar(status, silencioso) {
    var corpo = dadosFormulario();
    if (status === "publicado") corpo.status = "publicado";

    var metodo = editando ? "PATCH" : "POST";
    var caminho = editando ? "/admin/produtos/" + editando.id : "/admin/produtos";

    if (!editando) {
      if (!corpo.nome) { mostrar("Dê um nome à peça."); document.getElementById("nome").focus(); return Promise.reject(); }
      if (!corpo.categoria) { mostrar("Escolha uma categoria."); document.getElementById("categoria").focus(); return Promise.reject(); }
      if (!corpo.preco_min) { mostrar("Informe o preço."); document.getElementById("preco_min").focus(); return Promise.reject(); }
    }

    return Loja.api(caminho, { method: metodo, corpo: corpo }).then(function (r) {
      editando = r.produto;
      document.getElementById("editor-titulo").textContent = "Editar anúncio";
      if (!editando.imagens.length && document.getElementById("fotos").children.length) {
        editando.imagens = Array.from(document.getElementById("fotos").children).map(function (_, i) {
          return { id: i, arquivo: "" };
        });
      }
      atualizarEstado();
      if (silencioso) {
        document.getElementById("salvo-auto").textContent = "salvo";
        setTimeout(function () {
          if (!temporizador) document.getElementById("salvo-auto").textContent = "";
        }, 2500);
      }
      return r;
    }).catch(function (erro) {
      document.getElementById("salvo-auto").textContent = "";
      mostrar(erro.message);
      throw erro;
    });
  }

  document.getElementById("publicar").addEventListener("click", function () {
    var falta = faltando();
    if (falta.length) { mostrar("Falta: " + falta.join(", ") + "."); return; }
    salvar("publicado", true).then(function () {
      mostrar("Anúncio publicado no site.", true);
    });
  });

  document.getElementById("despublicar").addEventListener("click", function () {
    Loja.api("/admin/produtos/" + editando.id, { method: "PATCH", corpo: { status: "rascunho" } })
      .then(function () {
        editando.status = "rascunho";
        atualizarEstado();
        mostrar("Voltou para rascunho e saiu do site.", true);
      });
  });

  /* ------------------------------------------------------------ avaliações */

  function carregarAvaliacoes() {
    Loja.api("/admin/avaliacoes").then(function (d) {
      var alvo = document.getElementById("lista-avaliacoes");
      if (!d.avaliacoes.length) {
        alvo.innerHTML = '<p class="vazio-admin">Nenhuma avaliação recebida.</p>';
        return;
      }
      alvo.innerHTML = d.avaliacoes.map(function (a) {
        return '<article class="item-admin"><header><span>' + a.autor + " · " + a.produto +
          '</span><span class="pilula ' + (a.status === "aprovada" ? "publicado" : "rascunho") + '">' +
          a.status + "</span></header>" +
          '<span class="estrelinhas">' + Loja.estrelas(a.nota) + "</span>" +
          (a.texto ? "<blockquote>" + a.texto + "</blockquote>" : "") +
          '<div class="acoes">' +
          (a.status !== "aprovada" ? '<button type="button" data-aval="' + a.id + '" data-acao="aprovar">Aprovar</button>' : "") +
          (a.status !== "recusada" ? '<button type="button" data-aval="' + a.id + '" data-acao="recusar">Recusar</button>' : "") +
          "</div></article>";
      }).join("");

      alvo.querySelectorAll("[data-aval]").forEach(function (b) {
        b.addEventListener("click", function () {
          Loja.api("/admin/avaliacoes/" + b.dataset.aval + "/" + b.dataset.acao, { method: "POST" }).then(function () {
            mostrar("Avaliação atualizada.", true);
            carregarAvaliacoes();
          });
        });
      });
    });
  }

  /* ---------------------------------------------------------------- pedidos */

  var STATUS = ["novo", "combinado", "produzindo", "enviado", "concluido", "cancelado"];

  function carregarPedidos() {
    Loja.api("/admin/pedidos").then(function (d) {
      var alvo = document.getElementById("lista-pedidos");
      if (!d.pedidos.length) {
        alvo.innerHTML = '<p class="vazio-admin">Nenhum pedido recebido.</p>';
        return;
      }
      alvo.innerHTML = d.pedidos.map(function (p) {
        return '<article class="item-admin"><header><span>Pedido #' + p.id + " · " + p.nome +
          " · " + p.whatsapp + "</span><span>" + new Date(p.criado_em).toLocaleString("pt-BR") + "</span></header>" +
          "<ul>" + p.itens.map(function (i) { return "<li>" + i.qtd + "x " + i.nome + "</li>"; }).join("") + "</ul>" +
          "<strong>" + Loja.reais(p.subtotal) + "</strong>" +
          '<div class="acoes"><select data-status="' + p.id + '">' +
          STATUS.map(function (s) { return '<option value="' + s + '"' + (s === p.status ? " selected" : "") + ">" + s + "</option>"; }).join("") +
          '</select><a class="btn btn-ghost" target="_blank" rel="noopener" href="https://wa.me/' + p.whatsapp + '">Falar</a></div></article>';
      }).join("");

      alvo.querySelectorAll("[data-status]").forEach(function (s) {
        s.addEventListener("change", function () {
          Loja.api("/admin/pedidos/" + s.dataset.status + "/status", { method: "POST", corpo: { status: s.value } })
            .then(function () { mostrar("Status atualizado.", true); });
        });
      });
    });
  }

  /* ------------------------------------------------------------- campanhas */

  function carregarCampanhas() {
    Loja.api("/admin/campanhas").then(function (d) {
      var alvo = document.getElementById("lista-campanhas");
      alvo.innerHTML = d.campanhas.map(function (c) {
        return '<article class="item-admin"><header><span>' + c.rotulo + " · " + c.titulo +
          "</span><span>" + (c.ativo ? "ativa" : "inativa") + "</span></header>" +
          '<div class="acoes"><button type="button" data-camp="' + c.id + '">' +
          (c.ativo ? "Desativar" : "Ativar") + "</button></div></article>";
      }).join("");

      alvo.querySelectorAll("[data-camp]").forEach(function (b) {
        b.addEventListener("click", function () {
          var camp = d.campanhas.find(function (c) { return c.id === Number(b.dataset.camp); });
          Loja.api("/admin/campanhas/" + camp.id, { method: "PATCH", corpo: { ativo: camp.ativo ? 0 : 1 } })
            .then(function () { carregarCampanhas(); });
        });
      });
    });
  }

  document.getElementById("form-campanha").addEventListener("submit", function (e) {
    e.preventDefault();
    Loja.api("/admin/campanhas", {
      method: "POST",
      corpo: {
        titulo: document.getElementById("camp-titulo").value,
        chamada: document.getElementById("camp-chamada").value,
        rotulo: document.getElementById("camp-rotulo").value,
        imagem: document.getElementById("camp-imagem").value,
        destino: document.getElementById("camp-destino").value
      }
    }).then(function () {
      mostrar("Campanha adicionada.", true);
      e.target.reset();
      carregarCampanhas();
    }).catch(function (erro) { mostrar(erro.message); });
  });

  /* ----------------------------------------------------------------- config */

  var CAMPOS_CONFIG = {
    whatsapp: "cfg-whatsapp", telefone_exibicao: "cfg-telefone", email_contato: "cfg-email",
    aviso_frete: "cfg-aviso", instagram: "cfg-instagram", facebook: "cfg-facebook",
    tiktok: "cfg-tiktok", x: "cfg-x"
  };

  function carregarConfig() {
    Loja.api("/admin/config").then(function (d) {
      Object.keys(CAMPOS_CONFIG).forEach(function (chave) {
        document.getElementById(CAMPOS_CONFIG[chave]).value = d.config[chave] || "";
      });
    });
  }

  document.getElementById("form-config").addEventListener("submit", function (e) {
    e.preventDefault();
    var corpo = {};
    Object.keys(CAMPOS_CONFIG).forEach(function (chave) {
      corpo[chave] = document.getElementById(CAMPOS_CONFIG[chave]).value;
    });
    Loja.api("/admin/config", { method: "PATCH", corpo: corpo })
      .then(function () { mostrar("Configurações salvas.", true); })
      .catch(function (erro) { mostrar(erro.message); });
  });

  document.getElementById("sair").addEventListener("click", function () {
    Loja.sair().then(function () { location.href = "/"; });
  });

  /* ------------------------------------------------------------------ início */

  Promise.all([Loja.carregar(), Loja.api("/eu")]).then(function (res) {
    catalogo = res[0];
    var usuario = res[1].usuario;

    if (!usuario || usuario.papel !== "admin") {
      document.getElementById("aviso-ambiente").hidden = false;
      document.getElementById("aviso-ambiente").textContent =
        "Acesso restrito. Entre com a conta do ateliê para ver o painel.";
      setTimeout(function () { location.href = "/entrar.html?voltar=/admin.html"; }, 1600);
      return;
    }

    document.getElementById("categoria").innerHTML = catalogo.categorias.map(function (c) {
      return '<option value="' + c.slug + '">' + c.nome + "</option>";
    }).join("");

    carregarVisao();
    var inicial = location.hash.replace("#", "");
    if (inicial) {
      ir(inicial);
      if (inicial === "produtos") carregarProdutos();
      if (inicial === "avaliacoes") carregarAvaliacoes();
      if (inicial === "pedidos") carregarPedidos();
      if (inicial === "campanhas") carregarCampanhas();
      if (inicial === "config") carregarConfig();
    }
  }).catch(function (erro) {
    mostrar(erro.message);
  });
})();
