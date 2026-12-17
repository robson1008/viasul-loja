/* Minha conta */
(function () {
  "use strict";

  var aviso = document.getElementById("aviso");
  var catalogo = null;

  function mostrar(texto, ok) {
    aviso.textContent = texto;
    aviso.className = "aviso" + (ok ? " ok" : "");
    aviso.hidden = false;
    setTimeout(function () { aviso.hidden = true; }, 5000);
  }

  var STATUS = {
    novo: "Aguardando você",
    combinado: "Combinado",
    produzindo: "Em produção",
    enviado: "Enviado",
    concluido: "Concluído",
    cancelado: "Cancelado"
  };

  function carregar() {
    Promise.all([Loja.carregar(), Loja.api("/conta")]).then(function (res) {
      catalogo = res[0];
      var dados = res[1];

      document.getElementById("saudacao").textContent = "Olá, " + dados.usuario.nome.split(" ")[0];
      document.getElementById("nome").value = dados.usuario.nome;
      document.getElementById("whats").value = dados.usuario.whatsapp;
      document.getElementById("email").value = dados.usuario.email;
      document.getElementById("marketing").checked = dados.usuario.marketing;

      desenharFavoritos(dados.favoritos);
      desenharPedidos(dados.pedidos);
      desenharEnderecos(dados.enderecos);
    }).catch(function (erro) {
      if (erro.status === 401) {
        location.href = "/entrar.html?voltar=/conta.html";
        return;
      }
      mostrar(erro.message);
    });
  }

  function desenharFavoritos(lista) {
    var alvo = document.getElementById("favoritos");
    if (!lista.length) {
      alvo.innerHTML = '<p class="vazio">Nenhuma peça favoritada ainda. Toque no coração na vitrine.</p>';
      return;
    }
    alvo.innerHTML = lista.map(function (p) {
      return '<article class="fav-item"><a href="/?peca=' + p.slug + '#vitrine"><img src="' +
        (p.imagens[0] ? p.imagens[0].arquivo : "") + '" alt="' + p.nome + '" loading="lazy"></a>' +
        "<div><a href=\"/?peca=" + p.slug + '#vitrine">' + p.nome + "</a><p>" + Loja.reais(p.preco_min) + "</p></div></article>";
    }).join("");
  }

  function desenharPedidos(lista) {
    var alvo = document.getElementById("pedidos");
    if (!lista.length) {
      alvo.innerHTML = '<p class="vazio">Você ainda não fez pedidos. As encomendas combinadas aparecem aqui.</p>';
      return;
    }
    alvo.innerHTML = lista.map(function (p) {
      return '<article class="item-pedido"><header><span>Pedido #' + p.id + " · " +
        new Date(p.criado_em).toLocaleDateString("pt-BR") + '</span><span class="selo-status">' +
        (STATUS[p.status] || p.status) + "</span></header><ul>" +
        p.itens.map(function (i) { return "<li>" + i.qtd + "x " + i.nome + "</li>"; }).join("") +
        "</ul><strong>" + Loja.reais(p.subtotal) + "</strong></article>";
    }).join("");
  }

  function desenharEnderecos(lista) {
    var alvo = document.getElementById("enderecos");
    if (!lista.length) {
      alvo.innerHTML = '<p class="vazio">Nenhum endereço cadastrado.</p>';
      return;
    }
    alvo.innerHTML = lista.map(function (e) {
      return '<div class="endereco"><span>' + e.rua + ", " + e.numero +
        (e.complemento ? " — " + e.complemento : "") + "<br>" + e.cidade + " / " + e.uf + " · " + e.cep +
        '</span><button type="button" class="remover" data-endereco="' + e.id + '">remover</button></div>';
    }).join("");

    alvo.querySelectorAll("[data-endereco]").forEach(function (b) {
      b.addEventListener("click", function () {
        Loja.api("/conta/endereco/" + b.dataset.endereco, { method: "DELETE" }).then(carregar);
      });
    });
  }

  document.querySelectorAll(".conta-menu button").forEach(function (b) {
    b.addEventListener("click", function () {
      document.querySelectorAll(".conta-menu button").forEach(function (o) { o.classList.toggle("ativa", o === b); });
      document.querySelectorAll("[data-painel]").forEach(function (p) { p.hidden = p.dataset.painel !== b.dataset.secao; });
    });
  });

  document.getElementById("form-dados").addEventListener("submit", function (e) {
    e.preventDefault();
    Loja.api("/conta", {
      method: "PATCH",
      corpo: {
        nome: document.getElementById("nome").value.trim(),
        whatsapp: document.getElementById("whats").value.trim(),
        marketing: document.getElementById("marketing").checked
      }
    }).then(function () { mostrar("Dados salvos.", true); })
      .catch(function (erro) { mostrar(erro.message); });
  });

  document.getElementById("form-endereco").addEventListener("submit", function (e) {
    e.preventDefault();
    var campos = ["cep", "rua", "numero", "complemento", "cidade", "uf"];
    var corpo = {};
    campos.forEach(function (c) { corpo[c] = document.getElementById(c).value.trim(); });
    Loja.api("/conta/endereco", { method: "POST", corpo: corpo }).then(function () {
      mostrar("Endereço salvo.", true);
      e.target.reset();
      Loja.api("/conta").then(function (d) { desenharEnderecos(d.enderecos); });
    }).catch(function (erro) { mostrar(erro.message); });
  });

  document.getElementById("form-senha").addEventListener("submit", function (e) {
    e.preventDefault();
    Loja.api("/conta/senha", {
      method: "POST",
      corpo: { atual: document.getElementById("atual").value, nova: document.getElementById("nova").value }
    }).then(function () {
      mostrar("Senha alterada.", true);
      e.target.reset();
    }).catch(function (erro) { mostrar(erro.message); });
  });

  document.getElementById("sair").addEventListener("click", function () {
    Loja.sair().then(function () { location.href = "/"; });
  });

  carregar();
})();
