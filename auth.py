"""Senhas, sessões e tokens de acesso do ateliê."""
import hashlib
import hmac
import os
import re
import secrets
from datetime import datetime, timedelta, timezone

ITERACOES = 210_000
SESSAO_DIAS = 30
TOKEN_MINUTOS = 30

EMAIL_RE = re.compile(r"^[^@\s]+@[^@\s]+\.[a-z]{2,}$", re.I)


def gerar_hash(senha: str) -> str:
    sal = secrets.token_bytes(16)
    chave = hashlib.pbkdf2_hmac("sha256", senha.encode(), sal, ITERACOES)
    return f"pbkdf2${ITERACOES}${sal.hex()}${chave.hex()}"


def conferir_senha(senha: str, armazenado: str | None) -> bool:
    if not armazenado:
        return False
    try:
        _, iteracoes, sal_hex, chave_hex = armazenado.split("$")
        chave = hashlib.pbkdf2_hmac("sha256", senha.encode(), bytes.fromhex(sal_hex), int(iteracoes))
        return hmac.compare_digest(chave.hex(), chave_hex)
    except (ValueError, TypeError):
        return False


def email_valido(email: str) -> bool:
    return bool(EMAIL_RE.match(email or ""))


def senha_forte(senha: str) -> tuple[bool, str]:
    if len(senha) < 8:
        return False, "A senha precisa de pelo menos 8 caracteres."
    if not re.search(r"[A-Za-z]", senha) or not re.search(r"\d", senha):
        return False, "Use letras e números na senha."
    return True, ""


def criar_sessao(usuario_id: int, db) -> str:
    token = secrets.token_urlsafe(32)
    agora = datetime.now(timezone.utc)
    db.executar(
        "INSERT INTO sessoes (token, usuario_id, criado_em, expira_em) VALUES (?, ?, ?, ?)",
        (token, usuario_id, agora.isoformat(timespec="seconds"),
         (agora + timedelta(days=SESSAO_DIAS)).isoformat(timespec="seconds")),
    )
    return token


def usuario_da_sessao(token: str | None, db):
    if not token:
        return None
    linha = db.um(
        """SELECT u.* FROM sessoes s JOIN usuarios u ON u.id = s.usuario_id
           WHERE s.token = ? AND s.expira_em > ?""",
        (token, datetime.now(timezone.utc).isoformat(timespec="seconds")),
    )
    return linha


def encerrar_sessao(token: str | None, db) -> None:
    if token:
        db.executar("DELETE FROM sessoes WHERE token = ?", (token,))


def criar_token_magico(usuario_id: int, db) -> str:
    token = secrets.token_urlsafe(24)
    db.executar(
        "INSERT INTO tokens_magicos (token, usuario_id, expira_em) VALUES (?, ?, ?)",
        (token, usuario_id,
         (datetime.now(timezone.utc) + timedelta(minutes=TOKEN_MINUTOS)).isoformat(timespec="seconds")),
    )
    return token


def consumir_token_magico(token: str, db):
    linha = db.um(
        """SELECT * FROM tokens_magicos WHERE token = ? AND usado = 0 AND expira_em > ?""",
        (token, datetime.now(timezone.utc).isoformat(timespec="seconds")),
    )
    if not linha:
        return None
    db.executar("UPDATE tokens_magicos SET usado = 1 WHERE token = ?", (token,))
    return linha["usuario_id"]


def cookie_sessao(token: str, seguro: bool = False) -> str:
    # Secure só em https; em http://localhost o navegador descartaria o cookie.
    marca = "; Secure" if (seguro or os.environ.get("HTTPS")) else ""
    return f"sid={token}; Path=/; HttpOnly; SameSite=Lax; Max-Age={SESSAO_DIAS * 86400}{marca}"
