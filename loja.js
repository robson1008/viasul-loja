/* Camada de dados e sessão do site. */
(function () {
  "use strict";

  var estado = { usuario: null, catalogo: null };

  // Token CSRF: lido do cookie e reenviado em todo metodo mutante.
  function lerCookie(nome) {
    var par = document.cookie.split("; ").find(function (c) { return c.indexOf(nome + "=") === 0; });
    return par ? decodeURIComponent(par.slice(nome.length + 1)) : "";
  }

  function api(caminho, opcoes) {
    var cfg = Object.assign({ headers: {}, credentials: "same-origin" }, opcoes || {});
    var metodo = (cfg.method || "GET").toUpperCase();
    if (metodo !== "GET" && metodo !== "HEAD") {
      cfg.headers["X-CSRF-Token"] = lerCookie("csrf");
    }
    if (cfg.corpo !== undefined) {
      cfg.headers["Content-Type"] = "application/json";
      cfg.body = JSON.stringify(cfg.corpo);
      delete cfg.corpo;
    }
    return fetch("/api" + caminho, cfg).then(function (resposta) {
      return resposta.json().catch(function () { return {}; }).then(function (dados) {
        if (!resposta.ok) {
          var erro = new Error(dados.erro || "Algo deu errado.");
          erro.campo = dados.campo;
          erro.status = resposta.status;
          throw erro;
        }
        return dados;
      });
    });
  }

  function carregar() {
    return Promise.all([api("/eu"), api("/catalogo")]).then(function (res) {
      estado.usuario = res[0].usuario || null;
      estado.catalogo = res[1];
      return estado.catalogo;
    });
  }

  function reais(valor) {
    return Number(valor).toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
  }

  function parcelas(valor) {
    var vezes = valor >= 200 ? 6 : valor >= 100 ? 3 : 2;
    return vezes + "x de " + reais(valor / vezes) + " sem juros";
  }

  function estrelas(nota) {
    return "★".repeat(Math.round(nota)) + "☆".repeat(5 - Math.round(nota));
  }

  function linkWhats(numero, mensagem) {
    return "https://wa.me/" + numero + "?text=" + encodeURIComponent(mensagem);
  }

  window.Loja = {
    estado: estado,
    api: api,
    carregar: carregar,
    reais: reais,
    lerCookie: lerCookie,
    parcelas: parcelas,
    estrelas: estrelas,
    linkWhats: linkWhats,

    entrar: function (email, senha) {
      return api("/auth/entrar", { method: "POST", corpo: { email: email, senha: senha } });
    },
    cadastrar: function (dados) {
      return api("/auth/cadastro", { method: "POST", corpo: dados });
    },
    sair: function () {
      return api("/auth/sair", { method: "POST" });
    },
    favoritar: function (id) {
      return api("/favoritos/" + id, { method: "POST" });
    },
    avaliar: function (dados) {
      return api("/avaliacoes", { method: "POST", corpo: dados });
    },
    pedir: function (dados) {
      return api("/pedidos", { method: "POST", corpo: dados });
    }
  };
})();
