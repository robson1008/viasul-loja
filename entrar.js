/* Entrar / criar conta */
(function () {
  "use strict";

  var aviso = document.getElementById("aviso");
  var voltar = new URLSearchParams(location.search).get("voltar") || "/";

  function mostrar(texto, ok) {
    aviso.textContent = texto;
    aviso.className = "aviso" + (ok ? " ok" : "");
    aviso.hidden = false;
  }

  function limparErros(form) {
    form.querySelectorAll(".campo-erro").forEach(function (e) { e.remove(); });
    form.querySelectorAll("[aria-invalid]").forEach(function (e) { e.removeAttribute("aria-invalid"); });
  }

  function marcarErro(form, campo, mensagem) {
    var input = form.querySelector("#" + campo) || form.querySelector('[name="' + campo + '"]');
    if (input) {
      input.setAttribute("aria-invalid", "true");
      var e = document.createElement("span");
      e.className = "campo-erro";
      e.textContent = mensagem;
      input.insertAdjacentElement("afterend", e);
      input.focus();
    }
  }

  var abas = document.querySelectorAll(".aba");
  var formEntrar = document.getElementById("form-entrar");
  var formCriar = document.getElementById("form-criar");

  /* botão de ver a senha digitada */
  document.querySelectorAll("[data-ver-senha]").forEach(function (botao) {
    var alvo = document.getElementById(botao.getAttribute("data-ver-senha"));
    if (!alvo) return;

    botao.addEventListener("click", function () {
      var visivel = alvo.type === "text";
      var fim = alvo.value.length;
      var inicio = alvo.selectionStart === null ? fim : alvo.selectionStart;

      alvo.type = visivel ? "password" : "text";
      botao.setAttribute("aria-pressed", String(!visivel));
      var rotulo = visivel ? "Mostrar senha" : "Ocultar senha";
      botao.setAttribute("aria-label", rotulo);
      botao.setAttribute("title", rotulo);

      alvo.focus();
      try { alvo.setSelectionRange(inicio, inicio); } catch (e) {}
    });
  });

  abas.forEach(function (aba) {
    aba.addEventListener("click", function () {
      abas.forEach(function (a) {
        var ativa = a === aba;
        a.classList.toggle("ativa", ativa);
        a.setAttribute("aria-selected", String(ativa));
      });
      var criar = aba.dataset.aba === "criar";
      formEntrar.hidden = criar;
      formCriar.hidden = !criar;
      aviso.hidden = true;
      (criar ? formCriar : formEntrar).querySelector("input").focus();
    });
  });

  if (new URLSearchParams(location.search).get("erro") === "link") {
    mostrar("Esse link expirou ou já foi usado. Peça um novo.");
  }

  formEntrar.addEventListener("submit", function (e) {
    e.preventDefault();
    limparErros(formEntrar);
    var email = document.getElementById("e-email").value.trim();
    var senha = document.getElementById("e-senha").value;

    if (!email) return marcarErro(formEntrar, "e-email", "Informe o e-mail.");
    if (!senha) return marcarErro(formEntrar, "e-senha", "Informe a senha.");

    var botao = formEntrar.querySelector("[type=submit]");
    botao.disabled = true;
    botao.textContent = "Entrando…";

    Loja.entrar(email, senha).then(function () {
      location.href = voltar;
    }).catch(function (erro) {
      mostrar(erro.message);
      botao.disabled = false;
      botao.textContent = "Entrar";
    });
  });

  document.getElementById("link-magico").addEventListener("click", function () {
    var email = document.getElementById("e-email").value.trim();
    if (!email) return marcarErro(formEntrar, "e-email", "Informe o e-mail para receber o link.");
    Loja.api("/auth/magico", { method: "POST", corpo: { email: email } }).then(function (r) {
      mostrar(r.mensagem + (r.link_dev ? " Link de teste: " + r.link_dev : ""), true);
    }).catch(function (erro) { mostrar(erro.message); });
  });

  formCriar.addEventListener("submit", function (e) {
    e.preventDefault();
    limparErros(formCriar);

    var dados = {
      nome: document.getElementById("c-nome").value.trim(),
      email: document.getElementById("c-email").value.trim(),
      whatsapp: document.getElementById("c-whats").value.trim(),
      senha: document.getElementById("c-senha").value,
      marketing: document.getElementById("c-marketing").checked,
      termos: document.getElementById("c-termos").checked
    };

    if (!dados.nome) return marcarErro(formCriar, "c-nome", "Diga seu nome.");
    if (!dados.email) return marcarErro(formCriar, "c-email", "Informe o e-mail.");
    if (!dados.whatsapp) return marcarErro(formCriar, "c-whats", "Informe o WhatsApp.");
    if (dados.senha.length < 8) return marcarErro(formCriar, "c-senha", "A senha precisa de 8 caracteres.");
    if (!dados.termos) return mostrar("Aceite a política de privacidade para continuar.");

    var botao = formCriar.querySelector("[type=submit]");
    botao.disabled = true;
    botao.textContent = "Criando…";

    Loja.cadastrar(dados).then(function () {
      location.href = voltar;
    }).catch(function (erro) {
      if (erro.campo) {
        var mapa = { nome: "c-nome", email: "c-email", whatsapp: "c-whats", senha: "c-senha", termos: "c-termos" };
        marcarErro(formCriar, mapa[erro.campo] || erro.campo, erro.message);
      }
      mostrar(erro.message);
      botao.disabled = false;
      botao.textContent = "Criar minha conta";
    });
  });
})();
