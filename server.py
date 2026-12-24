"""Servidor da loja: API JSON, autenticação, upload e arquivos estáticos.

Rodar com:  python server.py
"""
import json
import mimetypes
import os
import re
import secrets
import shutil
import sqlite3
import traceback
import urllib.request
import unicodedata
from urllib.parse import quote
from datetime import datetime, timezone
from http.cookies import SimpleCookie
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from urllib.parse import parse_qs, unquote, urlparse

from dotenv import load_dotenv

load_dotenv()

import auth
import db

BASE = os.path.dirname(os.path.abspath(__file__))
PUBLICO = os.path.join(BASE, "public")
UPLOADS = os.path.join(BASE, "uploads")
PORTA = int(os.environ.get("PORTA", "5173"))
LIMITE_CORPO = 8 * 1024 * 1024

TIPOS_IMAGEM = {
    "image/jpeg": ".jpg",
    "image/png": ".png",
    "image/webp": ".webp",
    "image/avif": ".avif",
}

tentativas = {}

def agora() -> str:
    return datetime.now(timezone.utc).isoformat(timespec="seconds")

def slugificar(texto: str) -> str:
    sem_acento = unicodedata.normalize("NFKD", texto).encode("ascii", "ignore").decode()
    return re.sub(r"-+", "-", re.sub(r"[^a-z0-9]+", "-", sem_acento.lower())).strip("-") or "peca"

def limpar(texto, limite=2000) -> str:
    return str(texto or "").strip()[:limite]

def _rate_limit_db():
    import sqlite3
    conn = sqlite3.connect(os.path.join(BASE, "rate_limit.db"))
    conn.execute("""CREATE TABLE IF NOT EXISTS rate_limit (
        chave TEXT PRIMARY KEY,
        tentativas TEXT NOT NULL,
        atualizado_em TEXT NOT NULL
    )""")
    return conn

def limitar(chave: str, maximo: int, janela: int = 300) -> bool:
    import time

    agora_ts = time.time()
    historico = [t for t in tentativas.get(chave, []) if agora_ts - t < janela]
    if len(historico) >= maximo:
        tentativas[chave] = historico
        return False
    historico.append(agora_ts)
    tentativas[chave] = historico
    return True

def base_publica() -> str:
    return os.environ.get("BASE_URL", f"http://localhost:{PORTA}")

def endereco_publico(handler) -> str:
    """Usa o host que o visitante acessou, para o link funcionar também pelo túnel."""
    if os.environ.get("BASE_URL"):
        return os.environ["BASE_URL"]
    host = handler.headers.get("X-Forwarded-Host") or handler.headers.get("Host")
    if host:
        proto = handler.headers.get("X-Forwarded-Proto") or "http"
        return f"{proto}://{host}"
    return base_publica()

def config_tudo() -> dict:
    return {linha["chave"]: linha["valor"] for linha in db.consultar("SELECT chave, valor FROM config")}

def produto_json(linha, imagens=None) -> dict:
    return {
        "id": linha["id"],
        "slug": linha["slug"],
        "nome": linha["nome"],
        "descricao": linha["descricao"],
        "categoria": linha["categoria"],
        "preco_min": linha["preco_min"],
        "preco_max": linha["preco_max"],
        "novidade": bool(linha["novidade"]),
        "selo": linha["selo"],
        "nota": round(linha["nota"], 1),
        "votos": linha["votos"],
        "visitas": linha["visitas"],
        "estoque": linha["estoque"],
        "status": linha["status"],
        "imagens": [
            {"id": i["id"], "arquivo": i["arquivo"], "alt": i["alt"]}
            for i in (imagens if imagens is not None
                      else db.consultar("SELECT * FROM produto_imagens WHERE produto_id = ? ORDER BY ordem, id", (linha["id"],)))
        ],
    }

class Resposta(Exception):
    def __init__(self, status: int, corpo: dict):
        self.status = status
        self.corpo = corpo

class Handler(BaseHTTPRequestHandler):
    server_version = "CasaeCroche/1.0"

    def __init__(self, *args, **kwargs):
        super().__init__(*args, **kwargs)

    # ------------------------------------------------------------------ base

    def log_message(self, formato, *args):
        if os.environ.get("VERBOSO"):
            print("  ", formato % args)

    def enviar(self, status: int, corpo, tipo="application/json; charset=utf-8", extra=None):
        if isinstance(corpo, (dict, list)):
            dados = json.dumps(corpo, ensure_ascii=False).encode("utf-8")
        elif isinstance(corpo, str):
            dados = corpo.encode("utf-8")
        else:
            dados = corpo
        self.send_response(status)
        self.send_header("Content-Type", tipo)
        self.send_header("Content-Length", str(len(dados)))
        self.send_header("X-Content-Type-Options", "nosniff")
        self.send_header("Cache-Control", "no-store, must-revalidate")
        self.send_header("Referrer-Policy", "strict-origin-when-cross-origin")
        self.send_header("X-Frame-Options", "DENY")
        self.send_header("X-XSS-Protection", "1; mode=block")
        self.send_header("Permissions-Policy", "geolocation=(), microphone=(), camera=()")
        self.send_header("Content-Security-Policy",
            "default-src 'self'; "
            "script-src 'self' 'unsafe-inline' https://fonts.googleapis.com https://fonts.gstatic.com https://images.pexels.com; "
            "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com https://fonts.gstatic.com; "
            "img-src 'self' data: https://images.pexels.com https://images.unsplash.com https://viacep.com.br; "
            "font-src 'self' https://fonts.gstatic.com; "
            "connect-src 'self' https://images.pexels.com https://images.unsplash.com https://viacep.com.br https://wa.me; "
            "frame-ancestors 'none'; "
            "base-uri 'self'; "
            "form-action 'self' https://wa.me;")
        if not self.cookies().get("csrf"):
            self.send_header("Set-Cookie", self._csrf_header())
        for chave, valor in (extra or {}).items():
            self.send_header(chave, valor)
        self.end_headers()
        if self.command != "HEAD":
            self.wfile.write(dados)

    def erro(self, status: int, mensagem: str, campo: str | None = None):
        self.enviar(status, {"erro": mensagem, "campo": campo})

    def corpo(self) -> dict:
        tamanho = int(self.headers.get("Content-Length") or 0)
        if tamanho > LIMITE_CORPO:
            raise Resposta(413, {"erro": "Arquivo grande demais."})
        bruto = self.rfile.read(tamanho) if tamanho else b"{}"
        if not bruto:
            return {}
        try:
            return json.loads(bruto.decode("utf-8"))
        except (json.JSONDecodeError, UnicodeDecodeError):
            raise Resposta(400, {"erro": "Corpo inválido."})

    def por_https(self) -> bool:
        proto = self.headers.get("X-Forwarded-Proto") or ""
        return proto.lower() == "https" or self.headers.get("Host", "").startswith("https")

    def _csrf_token(self) -> str:
        jar = self.cookies()
        token = jar.get("csrf")
        if token:
            return token.value
        return secrets.token_urlsafe(32)

    def _csrf_header(self) -> str:
        # sem HttpOnly: o JS do site le o cookie e devolve em X-CSRF-Token
        return f"csrf={self._csrf_token()}; Path=/; SameSite=Lax{' Secure' if self.por_https() else ''}"

    def _validar_csrf(self) -> bool:
        if self.command in ("GET", "HEAD", "OPTIONS"):
            return True
        jar = self.cookies()
        cookie_token = jar.get("csrf")
        header_token = self.headers.get("X-CSRF-Token") or self.headers.get("X-Csrf-Token")
        if not cookie_token or not header_token:
            return False
        return secrets.compare_digest(cookie_token.value, header_token)

    def cookies(self) -> SimpleCookie:
        jar = SimpleCookie()
        jar.load(self.headers.get("Cookie") or "")
        return jar

    def sessao(self):
        return auth.usuario_da_sessao(self.cookies().get("sid").value if self.cookies().get("sid") else None, db)

    def exigir_login(self):
        usuario = self.sessao()
        if not usuario:
            raise Resposta(401, {"erro": "Entre na sua conta."})
        return usuario

    def exigir_admin(self):
        usuario = self.exigir_login()
        if usuario["papel"] != "admin":
            raise Resposta(403, {"erro": "Acesso restrito ao ateliê."})
        return usuario

    # ------------------------------------------------------------------ rotas

    def do_GET(self):
        self.despachar("GET")

    def do_HEAD(self):
        self.despachar("GET")

    def do_POST(self):
        self.despachar("POST")

    def do_PATCH(self):
        self.despachar("PATCH")

    def do_DELETE(self):
        self.despachar("DELETE")

    def despachar(self, metodo: str):
        caminho = unquote(urlparse(self.path).path)
        try:
            if caminho.startswith("/api/") and metodo in ("POST", "PATCH", "DELETE"):
                if not self._validar_csrf():
                    raise Resposta(403, {"erro": "Token CSRF invalido. Recarregue a pagina."})
            if caminho.startswith("/api/"):
                self.rotas_api(metodo, caminho)
            else:
                self.estatico(caminho)
        except Resposta as r:
            self.enviar(r.status, r.corpo)
        except Exception:
            traceback.print_exc()
            self.erro(500, "Erro interno. Tente de novo.")

    # ------------------------------------------------------------------ api

    def rotas_api(self, metodo: str, caminho: str):
        partes = [p for p in caminho.split("/") if p][1:]  # remove "api"

        if partes[:1] == ["catalogo"] and metodo == "GET":
            return self.catalogo()

        if partes[:1] == ["produto"] and metodo == "GET" and len(partes) == 2:
            return self.produto_detalhe(partes[1])

        if partes[:1] == ["frete"] and metodo == "POST":
            return self.calcular_frete()

        if partes[:1] == ["auth"]:
            if metodo == "POST" and partes[1:] == ["cadastro"]:
                return self.cadastro()
            if metodo == "POST" and partes[1:] == ["entrar"]:
                return self.entrar()
            if metodo == "POST" and partes[1:] == ["magico"]:
                return self.pedir_link()
            if metodo == "POST" and partes[1:] == ["sair"]:
                token = self.cookies().get("sid")
                auth.encerrar_sessao(token.value if token else None, db)
                return self.enviar(200, {"ok": True}, extra={"Set-Cookie": "sid=; Path=/; Max-Age=0"})
            if metodo == "GET" and len(partes) == 3 and partes[1] == "magico":
                return self.usar_link(partes[2])

        if partes[:1] == ["eu"] and metodo == "GET":
            usuario = self.sessao()
            return self.enviar(200, {"usuario": self.usuario_publico(usuario) if usuario else None})

        if partes[:1] == ["conta"]:
            if metodo == "GET":
                return self.minha_conta()
            if metodo == "PATCH":
                return self.editar_conta()
            if metodo == "POST" and partes[1:] == ["endereco"]:
                return self.criar_endereco()
            if metodo == "POST" and partes[1:] == ["senha"]:
                return self.trocar_senha()
            if metodo == "POST" and partes[1:] == ["sair"]:
                token = self.cookies().get("sid")
                auth.encerrar_sessao(token.value if token else None, db)
                return self.enviar(200, {"ok": True}, extra={"Set-Cookie": "sid=; Path=/; Max-Age=0"})

        if partes[:2] == ["conta", "endereco"] and metodo == "DELETE" and len(partes) == 3:
            return self.apagar_endereco(int(partes[2]))

        if partes[:1] == ["favoritos"] and metodo == "POST" and len(partes) == 2:
            return self.alternar_favorito(int(partes[1]))

        if partes[:2] == ["avaliacoes"] and metodo == "POST":
            return self.avaliar()

        if partes[:2] == ["pedidos"] and metodo == "POST":
            return self.registrar_pedido()

        if partes[:1] == ["admin"]:
            return self.rotas_admin(metodo, partes[1:])

        raise Resposta(404, {"erro": "Rota não encontrada."})

    def usuario_publico(self, usuario) -> dict:
        if not usuario:
            return {}
        return {
            "id": usuario["id"], "email": usuario["email"], "nome": usuario["nome"],
            "whatsapp": usuario["whatsapp"], "papel": usuario["papel"],
        }

    # ------------------------------------------------------------------ catálogo

    def catalogo(self):
        produtos = db.consultar(
            "SELECT * FROM produtos WHERE status = 'publicado' ORDER BY criado_em DESC, id DESC"
        )
        imagens = {}
        for linha in db.consultar("SELECT * FROM produto_imagens ORDER BY ordem, id"):
            imagens.setdefault(linha["produto_id"], []).append(linha)
        avaliacoes = db.consultar(
            "SELECT * FROM avaliacoes WHERE status = 'aprovada' ORDER BY criado_em DESC LIMIT 12"
        )
        campanhas = db.consultar("SELECT * FROM campanhas WHERE ativo = 1 ORDER BY ordem, id")
        config = config_tudo()

        self.enviar(200, {
            "categorias": db.consultar("SELECT * FROM categorias ORDER BY ordem"),
            "produtos": [produto_json(p, imagens.get(p["id"], [])) for p in produtos],
            "avaliacoes": avaliacoes,
            "campanhas": campanhas,
            "config": config,
        })

    def produto_detalhe(self, slug: str):
        linha = db.um("SELECT * FROM produtos WHERE slug = ? AND status = 'publicado'", (slug,))
        if not linha:
            return self.erro(404, "Peça não encontrada.")
        db.executar("UPDATE produtos SET visitas = visitas + 1 WHERE id = ?", (linha["id"],))

        imagens = db.consultar("SELECT * FROM produto_imagens WHERE produto_id = ? ORDER BY ordem, id", (linha["id"],))
        avaliacoes = db.consultar(
            "SELECT * FROM avaliacoes WHERE produto_id = ? AND status = 'aprovada' ORDER BY id DESC LIMIT 20", (linha["id"],))
        relacionados = db.consultar(
            """SELECT * FROM produtos WHERE status = 'publicado' AND categoria = ? AND id != ?
               ORDER BY visitas DESC LIMIT 4""", (linha["categoria"], linha["id"]))
        imagens_rel = {}
        for rel in relacionados:
            imagens_rel[rel["id"]] = db.consultar(
                "SELECT * FROM produto_imagens WHERE produto_id = ? ORDER BY ordem, id", (rel["id"],))

        categoria = db.um("SELECT * FROM categorias WHERE slug = ?", (linha["categoria"],))
        self.enviar(200, {
            "produto": produto_json(linha, imagens),
            "avaliacoes": avaliacoes,
            "relacionados": [produto_json(r, imagens_rel.get(r["id"], [])) for r in relacionados],
            "categoria": categoria,
            "config": config_tudo(),
        })

    def calcular_frete(self):
        """Consulta o CEP no ViaCEP e estima o frete pela tabela dos Correios."""
        if not limitar("frete:" + self.client_address[0], 40, 60):
            return self.erro(429, "Muitas consultas. Tente em um minuto.")

        dados = self.corpo()
        cep = re.sub(r"\D", "", str(dados.get("cep") or ""))
        if len(cep) != 8:
            return self.erro(422, "CEP precisa ter 8 números.", "cep")

        try:
            with urllib.request.urlopen(f"https://viacep.com.br/ws/{cep}/json/", timeout=8) as r:
                endereco = json.loads(r.read().decode("utf-8"))
        except Exception:
            return self.erro(502, "Não consegui consultar o CEP agora.")

        if endereco.get("erro"):
            return self.erro(404, "CEP não encontrado.", "cep")

        uf = endereco.get("uf") or ""
        regiao = (
            "Norte" if uf in ("AC", "AM", "AP", "PA", "RO", "RR", "TO") else
            "Nordeste" if uf in ("AL", "BA", "CE", "MA", "PB", "PE", "PI", "RN", "SE") else
            "Centro-Oeste" if uf in ("DF", "GO", "MT", "MS") else
            "Sudeste" if uf in ("ES", "MG", "RJ", "SP") else
            "Sul" if uf in ("PR", "RS", "SC") else "Brasil"
        )

        # tabela interna de referência (peso médio de peça artesanal)
        base = {"Sudeste": 21.9, "Sul": 26.9, "Centro-Oeste": 32.9, "Nordeste": 38.9, "Norte": 47.9}.get(regiao, 34.9)
        peso = 0.35
        valor = round(base + peso * 6, 2)
        prazo = {"Sudeste": (4, 7), "Sul": (5, 9), "Centro-Oeste": (6, 10),
                 "Nordeste": (7, 12), "Norte": (9, 15)}.get(regiao, (6, 12))

        try:
            subtotal = float(str(dados.get("subtotal") or 0).replace(",", "."))
        except ValueError:
            subtotal = 0.0
        gratis = subtotal >= 350

        self.enviar(200, {
            "regiao": regiao,
            "cidade": endereco.get("localidade"),
            "uf": uf,
            "prazo_min": prazo[0],
            "prazo_max": prazo[1],
            "valor": 0.0 if gratis else valor,
            "gratis": gratis,
            "transportadora": "Correios · PAC",
        })

    # ------------------------------------------------------------------ autenticação

    def cadastro(self):
        if not limitar("cadastro:" + self.client_address[0], 8):
            return self.erro(429, "Muitas tentativas. Espere um minuto.")
        dados = self.corpo()
        email = limpar(dados.get("email"), 120).lower()
        nome = limpar(dados.get("nome"), 80)
        whatsapp = re.sub(r"\D", "", limpar(dados.get("whatsapp"), 20))
        senha = str(dados.get("senha") or "")
        marketing = 1 if dados.get("marketing") else 0

        if not nome:
            return self.erro(422, "Diga como podemos te chamar.", "nome")
        if not auth.email_valido(email):
            return self.erro(422, "Confere o e-mail?", "email")
        if len(whatsapp) < 10:
            return self.erro(422, "Informe um WhatsApp com DDD.", "whatsapp")
        ok, aviso = auth.senha_forte(senha)
        if not ok:
            return self.erro(422, aviso, "senha")
        if dados.get("termos") is not True:
            return self.erro(422, "Aceite a política de privacidade.", "termos")
        if db.um("SELECT id FROM usuarios WHERE email = ?", (email,)):
            return self.erro(409, "Já existe uma conta com esse e-mail.", "email")

        usuario_id = db.executar(
            """INSERT INTO usuarios (email, nome, whatsapp, senha_hash, marketing, criado_em)
               VALUES (?, ?, ?, ?, ?, ?)""",
            (email, nome, whatsapp, auth.gerar_hash(senha), marketing, agora()),
        )
        db.registrar(usuario_id, "cadastro", email)
        token = auth.criar_sessao(usuario_id, db)
        self.enviar(201, {"usuario": self.usuario_publico(db.um("SELECT * FROM usuarios WHERE id = ?", (usuario_id,)))},
                    extra={"Set-Cookie": auth.cookie_sessao(token, self.por_https())})

    def entrar(self):
        if not limitar("entrar:" + self.client_address[0], 10):
            return self.erro(429, "Muitas tentativas. Espere um minuto.")
        dados = self.corpo()
        email = limpar(dados.get("email"), 120).lower()
        usuario = db.um("SELECT * FROM usuarios WHERE email = ?", (email,))
        if not usuario or not auth.conferir_senha(str(dados.get("senha") or ""), usuario["senha_hash"]):
            return self.erro(401, "E-mail ou senha não conferem.")
        token = auth.criar_sessao(usuario["id"], db)
        self.enviar(200, {"usuario": self.usuario_publico(usuario)}, extra={"Set-Cookie": auth.cookie_sessao(token, self.por_https())})

    def pedir_link(self):
        if not limitar("magico:" + self.client_address[0], 6):
            return self.erro(429, "Muitas tentativas. Espere um minuto.")
        dados = self.corpo()
        email = limpar(dados.get("email"), 120).lower()
        if not auth.email_valido(email):
            return self.erro(422, "Confere o e-mail?", "email")

        usuario = db.um("SELECT * FROM usuarios WHERE email = ?", (email,))
        if usuario:
            token = auth.criar_token_magico(usuario["id"], db)
            link = f"{endereco_publico(self)}/api/auth/magico/{token}"
            if os.environ.get("VERBOSO"):
                print("  Link de acesso:", link)
            self.enviar(200, {"ok": True, "mensagem": "Se o e-mail existir, o link chega em instantes.", "link_dev": link})
        else:
            self.enviar(200, {"ok": True, "mensagem": "Se o e-mail existir, o link chega em instantes."})

    def usar_link(self, token: str):
        usuario_id = auth.consumir_token_magico(token, db)
        if not usuario_id:
            return self.redirecionar("/entrar.html?erro=link")
        sessao = auth.criar_sessao(usuario_id, db)
        self.send_response(303)
        self.send_header("Location", "/conta.html")
        self.send_header("Set-Cookie", auth.cookie_sessao(sessao, self.por_https()))
        self.end_headers()

    def redirecionar(self, destino: str):
        self.send_response(303)
        self.send_header("Location", destino)
        self.end_headers()

    # ------------------------------------------------------------------ conta

    def minha_conta(self):
        usuario = self.exigir_login()
        detalhe = db.um("SELECT * FROM usuarios WHERE id = ?", (usuario["id"],))
        favoritos = db.consultar(
            """SELECT p.* FROM favoritos f JOIN produtos p ON p.id = f.produto_id
               WHERE f.usuario_id = ? ORDER BY f.criado_em DESC""", (usuario["id"],))
        pedidos = db.consultar(
            "SELECT * FROM pedidos WHERE usuario_id = ? ORDER BY id DESC", (usuario["id"],))
        enderecos = db.consultar("SELECT * FROM enderecos WHERE usuario_id = ? ORDER BY principal DESC, id DESC", (usuario["id"],))
        self.enviar(200, {
            "usuario": {**self.usuario_publico(detalhe), "marketing": bool(detalhe["marketing"]), "criado_em": detalhe["criado_em"]},
            "favoritos": [produto_json(p) for p in favoritos],
            "pedidos": [self.pedido_json(p) for p in pedidos],
            "enderecos": enderecos,
        })

    def editar_conta(self):
        usuario = self.exigir_login()
        dados = self.corpo()
        campos, valores = [], []

        if "nome" in dados:
            nome = limpar(dados["nome"], 80)
            if not nome:
                return self.erro(422, "Diga como podemos te chamar.", "nome")
            campos.append("nome = ?"); valores.append(nome)
        if "whatsapp" in dados:
            whats = re.sub(r"\D", "", limpar(dados["whatsapp"], 20))
            if len(whats) < 10:
                return self.erro(422, "Informe um WhatsApp com DDD.", "whatsapp")
            campos.append("whatsapp = ?"); valores.append(whats)
        if "marketing" in dados:
            campos.append("marketing = ?"); valores.append(1 if dados["marketing"] else 0)

        if not campos:
            return self.erro(422, "Nada para salvar.")
        valores.append(usuario["id"])
        db.executar(f"UPDATE usuarios SET {', '.join(campos)} WHERE id = ?", valores)
        db.registrar(usuario["id"], "conta.editar")
        self.enviar(200, {"ok": True})

    def trocar_senha(self):
        usuario = self.exigir_login()
        dados = self.corpo()
        atual = str(dados.get("atual") or "")
        nova = str(dados.get("nova") or "")
        if usuario["senha_hash"] and not auth.conferir_senha(atual, usuario["senha_hash"]):
            return self.erro(401, "A senha atual não confere.", "atual")
        ok, aviso = auth.senha_forte(nova)
        if not ok:
            return self.erro(422, aviso, "nova")
        db.executar("UPDATE usuarios SET senha_hash = ? WHERE id = ?", (auth.gerar_hash(nova), usuario["id"]))
        db.registrar(usuario["id"], "conta.senha")
        self.enviar(200, {"ok": True})

    def criar_endereco(self):
        usuario = self.exigir_login()
        dados = self.corpo()
        campos = {"cep": 9, "rua": 120, "numero": 12, "cidade": 80, "uf": 2}
        limpos = {}
        for campo, limite in campos.items():
            valor = limpar(dados.get(campo), limite)
            if not valor:
                return self.erro(422, "Preencha o endereço completo.", campo)
            limpos[campo] = valor
        if len(limpos["uf"]) != 2:
            return self.erro(422, "UF com 2 letras.", "uf")
        total = db.um("SELECT COUNT(*) AS n FROM enderecos WHERE usuario_id = ?", (usuario["id"],))["n"]
        db.executar(
            """INSERT INTO enderecos (usuario_id, cep, rua, numero, complemento, cidade, uf, principal)
               VALUES (?, ?, ?, ?, ?, ?, ?, ?)""",
            (usuario["id"], limpos["cep"], limpos["rua"], limpar(dados.get("numero"), 12),
             limpar(dados.get("complemento"), 60), limpos["cidade"], limpos["uf"].upper(), 1 if total == 0 else 0),
        )
        self.enviar(201, {"ok": True})

    def apagar_endereco(self, endereco_id: int):
        usuario = self.exigir_login()
        db.executar("DELETE FROM enderecos WHERE id = ? AND usuario_id = ?", (endereco_id, usuario["id"]))
        self.enviar(200, {"ok": True})

    def alternar_favorito(self, produto_id: int):
        usuario = self.exigir_login()
        if not db.um("SELECT id FROM produtos WHERE id = ?", (produto_id,)):
            return self.erro(404, "Peça não encontrada.")
        existe = db.um("SELECT 1 FROM favoritos WHERE usuario_id = ? AND produto_id = ?", (usuario["id"], produto_id))
        if existe:
            db.executar("DELETE FROM favoritos WHERE usuario_id = ? AND produto_id = ?", (usuario["id"], produto_id))
            return self.enviar(200, {"favoritado": False})
        db.executar("INSERT INTO favoritos (usuario_id, produto_id, criado_em) VALUES (?, ?, ?)",
                    (usuario["id"], produto_id, agora()))
        self.enviar(200, {"favoritado": True})

    # ------------------------------------------------------------------ avaliações e pedidos

    def avaliar(self):
        if not limitar("avaliar:" + self.client_address[0], 12):
            return self.erro(429, "Calma nas estrelas. Tente em um minuto.")
        dados = self.corpo()
        usuario = self.sessao()
        try:
            produto_id = int(dados.get("produto_id"))
            nota = int(dados.get("nota"))
        except (TypeError, ValueError):
            return self.erro(422, "Informe a peça e a nota.")
        if nota < 1 or nota > 5:
            return self.erro(422, "Nota de 1 a 5.")

        produto = db.um("SELECT * FROM produtos WHERE id = ?", (produto_id,))
        if not produto:
            return self.erro(404, "Peça não encontrada.")

        autor = limpar(dados.get("autor") or (usuario["nome"] if usuario else ""), 60) or "Cliente"
        texto = limpar(dados.get("texto"), 600)
        db.executar(
            """INSERT INTO avaliacoes (produto_id, usuario_id, autor, nota, texto, status, criado_em)
               VALUES (?, ?, ?, ?, ?, ?, ?)""",
            (produto_id, usuario["id"] if usuario else None, autor, nota, texto, "aprovada", agora()),
        )
        votos = produto["votos"] + 1
        media = (produto["nota"] * produto["votos"] + nota) / votos
        db.executar("UPDATE produtos SET nota = ?, votos = ? WHERE id = ?", (media, votos, produto_id))
        self.enviar(201, {"nota": round(media, 1), "votos": votos})

    def pedido_json(self, linha) -> dict:
        return {
            "id": linha["id"], "nome": linha["nome"], "whatsapp": linha["whatsapp"],
            "itens": json.loads(linha["itens"]), "subtotal": linha["subtotal"],
            "status": linha["status"], "criado_em": linha["criado_em"],
        }

    def registrar_pedido(self):
        dados = self.corpo()
        usuario = self.sessao()
        itens = dados.get("itens") or []
        if not isinstance(itens, list) or not itens:
            return self.erro(422, "Sacola vazia.")

        limpos, subtotal = [], 0.0
        for item in itens[:40]:
            try:
                produto_id = int(item.get("id"))
                qtd = max(1, min(99, int(item.get("qtd") or 1)))
            except (TypeError, ValueError):
                continue
            produto = db.um("SELECT * FROM produtos WHERE id = ?", (produto_id,))
            if not produto or produto["estoque"] <= 0:
                continue
            qtd = min(qtd, produto["estoque"])
            limpos.append({"id": produto_id, "nome": produto["nome"], "qtd": qtd, "preco": produto["preco_min"]})
            subtotal += produto["preco_min"] * qtd
        if not limpos:
            return self.erro(422, "Nenhuma peça válida na sacola.")

        nome = limpar(dados.get("nome") or (usuario["nome"] if usuario else ""), 80)
        whats = re.sub(r"\D", "", limpar(dados.get("whatsapp") or (usuario["whatsapp"] if usuario else ""), 20))
        if not nome or len(whats) < 10:
            return self.erro(422, "Informe nome e WhatsApp para combinarmos.")

        for item in limpos:
            db.executar("UPDATE produtos SET estoque = MAX(0, estoque - ?) WHERE id = ?", (item["qtd"], item["id"]))

        pedido_id = db.executar(
            """INSERT INTO pedidos (usuario_id, nome, whatsapp, itens, subtotal, status, criado_em)
               VALUES (?, ?, ?, ?, ?, 'novo', ?)""",
            (usuario["id"] if usuario else None, nome, whats, json.dumps(limpos, ensure_ascii=False), subtotal, agora()),
        )

        cfg = config_tudo()
        linhas = "\n".join(f"• {i['qtd']}x {i['nome']}" for i in limpos)
        mensagem = (
            f"Oi! Quero encomendar estas peças pelo site (pedido #{pedido_id}):\n{linhas}\n\n"
            f"Subtotal: R$ {subtotal:.2f}\nPodemos combinar cor, prazo e frete?"
        ).replace(".", ",")
        link = f"https://wa.me/{cfg.get('whatsapp', '')}?text=" + quote(mensagem)
        self.enviar(201, {"pedido": pedido_id, "link": link})

    # ------------------------------------------------------------------ admin

    def rotas_admin(self, metodo: str, partes: list):
        usuario = self.exigir_admin()

        if not partes:
            if metodo == "GET":
                return self.enviar(200, {
                    "publicados": db.um("SELECT COUNT(*) AS n FROM produtos WHERE status='publicado'")["n"],
                    "rascunhos": db.um("SELECT COUNT(*) AS n FROM produtos WHERE status='rascunho'")["n"],
                    "pendentes": db.um("SELECT COUNT(*) AS n FROM avaliacoes WHERE status='pendente'")["n"],
                    "pedidos_novos": db.um("SELECT COUNT(*) AS n FROM pedidos WHERE status='novo'")["n"],
                    "clientes": db.um("SELECT COUNT(*) AS n FROM usuarios WHERE papel='cliente'")["n"],
                })
            return self.erro(405, "Método não permitido.")

        if partes[0] == "produtos":
            if len(partes) == 1 and metodo == "GET":
                linhas = db.consultar("SELECT * FROM produtos ORDER BY atualizado_em DESC")
                return self.enviar(200, {"produtos": [produto_json(l) for l in linhas]})
            if len(partes) == 1 and metodo == "POST":
                return self.criar_produto(usuario)
            if len(partes) == 2 and metodo == "PATCH":
                return self.editar_produto(usuario, int(partes[1]))
            if len(partes) == 2 and metodo == "DELETE":
                db.executar("UPDATE produtos SET status='arquivado', atualizado_em=? WHERE id=?", (agora(), int(partes[1])))
                db.registrar(usuario["id"], "produto.arquivar", partes[1])
                return self.enviar(200, {"ok": True})
            if len(partes) == 3 and partes[2] == "imagem" and metodo == "POST":
                return self.subir_imagem(usuario, int(partes[1]))
            if len(partes) == 3 and partes[2] == "capa" and metodo == "POST":
                return self.definir_capa(int(partes[1]))

        if partes[0] == "imagens" and len(partes) == 2 and metodo == "DELETE":
            linha = db.um("SELECT * FROM produto_imagens WHERE id = ?", (int(partes[1]),))
            if linha:
                db.executar("DELETE FROM produto_imagens WHERE id = ?", (linha["id"],))
            return self.enviar(200, {"ok": True})

        if partes[0] == "avaliacoes":
            if len(partes) == 1 and metodo == "GET":
                return self.enviar(200, {"avaliacoes": db.consultar(
                    """SELECT a.*, p.nome AS produto FROM avaliacoes a
                       JOIN produtos p ON p.id = a.produto_id ORDER BY a.id DESC LIMIT 100""")})
            if len(partes) == 3 and metodo == "POST" and partes[2] in ("aprovar", "recusar"):
                novo = "aprovada" if partes[2] == "aprovar" else "recusada"
                db.executar("UPDATE avaliacoes SET status = ? WHERE id = ?", (novo, int(partes[1])))
                return self.enviar(200, {"ok": True})

        if partes[0] == "pedidos":
            if len(partes) == 1 and metodo == "GET":
                return self.enviar(200, {"pedidos": [self.pedido_json(p) for p in
                                                     db.consultar("SELECT * FROM pedidos ORDER BY id DESC LIMIT 100")]})
            if len(partes) == 3 and metodo == "POST" and partes[2] == "status":
                dados = self.corpo()
                novo = limpar(dados.get("status"), 20)
                if novo not in ("novo", "combinado", "produzindo", "enviado", "concluido", "cancelado"):
                    return self.erro(422, "Status inválido.")
                db.executar("UPDATE pedidos SET status = ? WHERE id = ?", (novo, int(partes[1])))
                return self.enviar(200, {"ok": True})

        if partes[0] == "campanhas":
            if len(partes) == 1 and metodo == "GET":
                return self.enviar(200, {"campanhas": db.consultar("SELECT * FROM campanhas ORDER BY ordem")})
            if len(partes) == 1 and metodo == "POST":
                dados = self.corpo()
                db.executar(
                    """INSERT INTO campanhas (titulo, chamada, rotulo, imagem, destino, nota, ativo, ordem)
                       VALUES (?, ?, ?, ?, ?, ?, ?, ?)""",
                    (limpar(dados.get("titulo"), 80), limpar(dados.get("chamada"), 80),
                     limpar(dados.get("rotulo"), 40), limpar(dados.get("imagem"), 300),
                     limpar(dados.get("destino") or "#vitrine", 60), dados.get("nota") or 5.0,
                     1 if dados.get("ativo", True) else 0, int(dados.get("ordem") or 99)))
                return self.enviar(201, {"ok": True})
            if len(partes) == 2 and metodo == "PATCH":
                dados = self.corpo()
                campos = []
                for campo in ("titulo", "chamada", "rotulo", "imagem", "destino", "ordem", "ativo"):
                    if campo in dados:
                        campos.append(f"{campo} = ?")
                if not campos:
                    return self.erro(422, "Nada para salvar.")
                valores = [dados[c] for c in ("titulo", "chamada", "rotulo", "imagem", "destino", "ordem", "ativo") if c in dados]
                valores.append(int(partes[1]))
                db.executar(f"UPDATE campanhas SET {', '.join(campos)} WHERE id = ?", valores)
                return self.enviar(200, {"ok": True})

        if partes[0] == "config":
            if metodo == "GET":
                return self.enviar(200, {"config": config_tudo()})
            if metodo == "PATCH":
                dados = self.corpo()
                for chave, valor in dados.items():
                    if chave in db.CONFIG_PADRAO:
                        db.executar("UPDATE config SET valor = ? WHERE chave = ?", (limpar(valor, 300), chave))
                db.registrar(usuario["id"], "config.editar")
                return self.enviar(200, {"ok": True})

        raise Resposta(404, {"erro": "Rota de admin não encontrada."})

    def exigir_produto(self, dados: dict, atual=None) -> dict:
        campos = dict(atual or {})
        if "nome" in dados:
            nome = limpar(dados["nome"], 120)
            if not nome:
                raise Resposta(422, {"erro": "Dê um nome à peça.", "campo": "nome"})
            campos["nome"] = nome
        if "descricao" in dados:
            campos["descricao"] = limpar(dados["descricao"], 800)
        if "categoria" in dados:
            if not db.um("SELECT 1 FROM categorias WHERE slug = ?", (dados["categoria"],)):
                raise Resposta(422, {"erro": "Escolha uma categoria.", "campo": "categoria"})
            campos["categoria"] = dados["categoria"]
        if "preco_min" in dados:
            try:
                valor = float(str(dados["preco_min"]).replace(",", "."))
            except ValueError:
                raise Resposta(422, {"erro": "Preço inválido.", "campo": "preco_min"})
            if valor <= 0:
                raise Resposta(422, {"erro": "Preço maior que zero.", "campo": "preco_min"})
            campos["preco_min"] = valor
        if "preco_max" in dados:
            campos["preco_max"] = float(str(dados["preco_max"]).replace(",", ".")) if dados["preco_max"] else None
        if "selo" in dados:
            campos["selo"] = limpar(dados["selo"], 30)
        if "estoque" in dados:
            try:
                restante = int(str(dados["estoque"]).strip() or 0)
            except ValueError:
                raise Resposta(422, {"erro": "Estoque inválido.", "campo": "estoque"})
            if restante < 0:
                raise Resposta(422, {"erro": "Estoque não pode ser negativo.", "campo": "estoque"})
            campos["estoque"] = restante
        if "novidade" in dados:
            campos["novidade"] = 1 if dados["novidade"] else 0
        if "status" in dados:
            if dados["status"] not in ("rascunho", "publicado", "arquivado"):
                raise Resposta(422, {"erro": "Status inválido."})
            campos["status"] = dados["status"]
        return campos

    def criar_produto(self, usuario):
        dados = self.corpo()
        campos = self.exigir_produto(dados)
        for obrigatorio in ("nome", "categoria", "preco_min"):
            if not campos.get(obrigatorio):
                raise Resposta(422, {"erro": "Preencha nome, categoria e preço."})

        base_slug = slugificar(campos["nome"])
        slug, n = base_slug, 1
        while db.um("SELECT 1 FROM produtos WHERE slug = ?", (slug,)):
            n += 1
            slug = f"{base_slug}-{n}"

        produto_id = db.executar(
            """INSERT INTO produtos (slug, nome, descricao, categoria, preco_min, preco_max, novidade, selo,
                                     estoque, status, criado_em, atualizado_em)
               VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)""",
            (slug, campos["nome"], campos.get("descricao", ""), campos["categoria"], campos["preco_min"],
             campos.get("preco_max"), campos.get("novidade", 0), campos.get("selo", ""),
             campos.get("estoque", 5), campos.get("status", "rascunho"), agora(), agora()),
        )
        db.registrar(usuario["id"], "produto.criar", slug)
        self.enviar(201, {"produto": produto_json(db.um("SELECT * FROM produtos WHERE id = ?", (produto_id,)), [])})

    def editar_produto(self, usuario, produto_id: int):
        atual = db.um("SELECT * FROM produtos WHERE id = ?", (produto_id,))
        if not atual:
            return self.erro(404, "Peça não encontrada.")
        dados = self.corpo()
        campos = self.exigir_produto(dados, atual)
        campos.pop("id", None); campos.pop("criado_em", None); campos.pop("slug", None)
        campos.pop("visitas", None); campos.pop("nota", None); campos.pop("votos", None)
        campos["atualizado_em"] = agora()

        if campos.get("status") == "publicado":
            tem_foto = db.um("SELECT 1 FROM produto_imagens WHERE produto_id = ?", (produto_id,))
            if not tem_foto:
                raise Resposta(422, {"erro": "Adicione ao menos uma foto antes de publicar.", "campo": "imagens"})

        colunas = ", ".join(f"{c} = ?" for c in campos)
        db.executar(f"UPDATE produtos SET {colunas} WHERE id = ?", [*campos.values(), produto_id])
        db.registrar(usuario["id"], "produto.editar", atual["slug"])
        self.enviar(200, {"produto": produto_json(db.um("SELECT * FROM produtos WHERE id = ?", (produto_id,)))})

    def subir_imagem(self, usuario, produto_id: int):
        if not db.um("SELECT 1 FROM produtos WHERE id = ?", (produto_id,)):
            return self.erro(404, "Peça não encontrada.")

        tipo = self.headers.get("Content-Type", "")
        if "multipart/form-data" not in tipo:
            return self.erro(415, "Envie a foto como formulário.")
        fronteira = tipo.split("boundary=", 1)[-1].strip().strip('"')
        tamanho = int(self.headers.get("Content-Length") or 0)
        if tamanho > LIMITE_CORPO:
            return self.erro(413, "Foto maior que 8 MB.")
        if tamanho > 5 * 1024 * 1024:
            return self.erro(413, "Foto acima de 5 MB.")
        bruto = self.rfile.read(tamanho)

        arquivo, alt = None, ""
        for parte in bruto.split(b"--" + fronteira.encode()):
            if b'name="foto"' not in parte:
                if b'name="alt"' in parte:
                    alt = parte.split(b"\r\n\r\n", 1)[-1].split(b"\r\n--")[0].decode("utf-8", "ignore")
                continue
            cabecalho, _, corpo = parte.partition(b"\r\n\r\n")
            arquivo = corpo.rsplit(b"\r\n", 1)[0]
            mime = re.search(rb"Content-Type:\s*([\w/+.-]+)", cabecalho)
            mime = mime.group(1).decode() if mime else "image/jpeg"
            if mime not in TIPOS_IMAGEM:
                return self.erro(415, "Use JPG, PNG, WebP ou AVIF.")

        if arquivo:
            if not self._validar_magic_bytes(arquivo, mime):
                return self.erro(415, "Arquivo de imagem invalido ou corrompido.")

        if not arquivo:
            return self.erro(422, "Nenhuma foto recebida.")
        os.makedirs(UPLOADS, exist_ok=True)
        nome = f"{produto_id}-{secrets.token_hex(6)}{TIPOS_IMAGEM.get(mime, '.jpg')}"
        with open(os.path.join(UPLOADS, nome), "wb") as destino:
            destino.write(arquivo)

        ordem = db.um("SELECT COALESCE(MAX(ordem), -1) + 1 AS n FROM produto_imagens WHERE produto_id = ?", (produto_id,))["n"]
        imagem_id = db.executar(
            "INSERT INTO produto_imagens (produto_id, arquivo, alt, ordem) VALUES (?, ?, ?, ?)",
            (produto_id, "/uploads/" + nome, limpar(alt, 160), ordem),
        )
        db.registrar(usuario["id"], "produto.imagem", nome)
        self.enviar(201, {"id": imagem_id, "arquivo": "/uploads/" + nome})

    def definir_capa(self, imagem_id: int):
        linha = db.um("SELECT * FROM produto_imagens WHERE id = ?", (imagem_id,))
        if not linha:
            return self.erro(404, "Imagem não encontrada.")
        db.executar("UPDATE produto_imagens SET ordem = ordem + 1 WHERE produto_id = ?", (linha["produto_id"],))
        db.executar("UPDATE produto_imagens SET ordem = 0 WHERE id = ?", (imagem_id,))
        self.enviar(200, {"ok": True})

    # ------------------------------------------------------------------ estático

    def estatico(self, caminho: str):
        if caminho in ("/", ""):
            caminho = "/index.html"
        if caminho == "/admin":
            caminho = "/admin.html"
        if caminho in ("/conta", "/conta/"):
            caminho = "/conta.html"
        if caminho in ("/entrar", "/entrar/"):
            caminho = "/entrar.html"
        if caminho in ("/privacidade", "/privacidade/"):
            caminho = "/privacidade.html"
        if caminho.startswith("/peca/"):
            caminho = "/peca.html"

        if caminho.startswith("/uploads/"):
            raiz = UPLOADS
            relativo = caminho[len("/uploads/"):]
        else:
            raiz = PUBLICO
            relativo = caminho.lstrip("/")

        destino = os.path.normpath(os.path.join(raiz, relativo))
        destino_real = os.path.realpath(destino)
        raiz_real = os.path.realpath(raiz)
        if not destino_real.startswith(raiz_real) or not os.path.isfile(destino_real):
            return self.erro(404, "Arquivo não encontrado.")

        tipo = mimetypes.guess_type(destino)[0] or "application/octet-stream"
        if tipo.startswith("text/") or tipo in ("application/javascript", "application/json", "image/svg+xml"):
            tipo += "; charset=utf-8"
        with open(destino, "rb") as f:
            self.enviar(200, f.read(), tipo)

def preparar() -> None:
    os.makedirs(PUBLICO, exist_ok=True)
    for arquivo in ("index.html", "styles.css", "script.js", "loja.js", "admin.html", "admin.css", "admin.js",
                    "conta.html", "conta.css", "conta.js", "entrar.html", "entrar.js", "privacidade.html",
                    "peca.html", "peca.css", "peca.js",
                    "manifest.json", "robots.txt", "sitemap.xml"):
        origem = os.path.join(BASE, arquivo)
        if os.path.isfile(origem):
            shutil.copy2(origem, os.path.join(PUBLICO, arquivo))
    db.inicializar()

if __name__ == "__main__":
    preparar()
    print(f"\n  Viasul no ar:  http://localhost:{PORTA}")
    print(f"  Painel do ateliê:     http://localhost:{PORTA}/admin\n")
    print(f"  Admin: admin@viasul.com.br / {os.environ.get('ADMIN_SENHA', '(senha do .env)')}\n")
    ThreadingHTTPServer(("127.0.0.1", PORTA), Handler).serve_forever()
