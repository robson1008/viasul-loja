"""Banco de dados da Viasul: esquema, políticas e dados iniciais."""
import os
import sqlite3
from datetime import datetime, timezone

BASE = os.path.dirname(os.path.abspath(__file__))
DB_PATH = os.path.join(BASE, "loja.db")

SCHEMA = """
PRAGMA journal_mode = WAL;
PRAGMA foreign_keys = ON;

CREATE TABLE IF NOT EXISTS usuarios (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  email TEXT NOT NULL UNIQUE,
  nome TEXT NOT NULL DEFAULT '',
  whatsapp TEXT NOT NULL DEFAULT '',
  senha_hash TEXT,
  papel TEXT NOT NULL DEFAULT 'cliente' CHECK (papel IN ('cliente', 'admin')),
  marketing INTEGER NOT NULL DEFAULT 0,
  criado_em TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS sessoes (
  token TEXT PRIMARY KEY,
  usuario_id INTEGER NOT NULL REFERENCES usuarios(id) ON DELETE CASCADE,
  criado_em TEXT NOT NULL,
  expira_em TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS tokens_magicos (
  token TEXT PRIMARY KEY,
  usuario_id INTEGER NOT NULL REFERENCES usuarios(id) ON DELETE CASCADE,
  expira_em TEXT NOT NULL,
  usado INTEGER NOT NULL DEFAULT 0
);

CREATE TABLE IF NOT EXISTS categorias (
  slug TEXT PRIMARY KEY,
  nome TEXT NOT NULL,
  ordem INTEGER NOT NULL DEFAULT 0
);

CREATE TABLE IF NOT EXISTS produtos (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  slug TEXT NOT NULL UNIQUE,
  nome TEXT NOT NULL,
  descricao TEXT NOT NULL DEFAULT '',
  categoria TEXT NOT NULL REFERENCES categorias(slug),
  preco_min REAL NOT NULL,
  preco_max REAL,
  novidade INTEGER NOT NULL DEFAULT 0,
  selo TEXT NOT NULL DEFAULT '',
  nota REAL NOT NULL DEFAULT 5,
  votos INTEGER NOT NULL DEFAULT 0,
  visitas INTEGER NOT NULL DEFAULT 0,
  estoque INTEGER NOT NULL DEFAULT 5,
  status TEXT NOT NULL DEFAULT 'rascunho' CHECK (status IN ('rascunho', 'publicado', 'arquivado')),
  criado_em TEXT NOT NULL,
  atualizado_em TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS produto_imagens (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  produto_id INTEGER NOT NULL REFERENCES produtos(id) ON DELETE CASCADE,
  arquivo TEXT NOT NULL,
  alt TEXT NOT NULL DEFAULT '',
  ordem INTEGER NOT NULL DEFAULT 0
);

CREATE TABLE IF NOT EXISTS avaliacoes (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  produto_id INTEGER NOT NULL REFERENCES produtos(id) ON DELETE CASCADE,
  usuario_id INTEGER REFERENCES usuarios(id) ON DELETE SET NULL,
  autor TEXT NOT NULL,
  nota INTEGER NOT NULL CHECK (nota BETWEEN 1 AND 5),
  texto TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'pendente' CHECK (status IN ('pendente', 'aprovada', 'recusada')),
  criado_em TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS favoritos (
  usuario_id INTEGER NOT NULL REFERENCES usuarios(id) ON DELETE CASCADE,
  produto_id INTEGER NOT NULL REFERENCES produtos(id) ON DELETE CASCADE,
  criado_em TEXT NOT NULL,
  PRIMARY KEY (usuario_id, produto_id)
);

CREATE TABLE IF NOT EXISTS enderecos (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  usuario_id INTEGER NOT NULL REFERENCES usuarios(id) ON DELETE CASCADE,
  cep TEXT NOT NULL,
  rua TEXT NOT NULL,
  numero TEXT NOT NULL,
  complemento TEXT NOT NULL DEFAULT '',
  cidade TEXT NOT NULL,
  uf TEXT NOT NULL,
  principal INTEGER NOT NULL DEFAULT 0
);

CREATE TABLE IF NOT EXISTS pedidos (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  usuario_id INTEGER REFERENCES usuarios(id) ON DELETE SET NULL,
  nome TEXT NOT NULL,
  whatsapp TEXT NOT NULL,
  itens TEXT NOT NULL,
  subtotal REAL NOT NULL,
  status TEXT NOT NULL DEFAULT 'novo' CHECK (status IN ('novo', 'combinado', 'produzindo', 'enviado', 'concluido', 'cancelado')),
  criado_em TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS campanhas (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  titulo TEXT NOT NULL,
  chamada TEXT NOT NULL,
  rotulo TEXT NOT NULL DEFAULT '',
  imagem TEXT NOT NULL,
  destino TEXT NOT NULL DEFAULT '#vitrine',
  nota REAL,
  ativo INTEGER NOT NULL DEFAULT 1,
  ordem INTEGER NOT NULL DEFAULT 0
);

CREATE TABLE IF NOT EXISTS config (
  chave TEXT PRIMARY KEY,
  valor TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS auditoria (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  usuario_id INTEGER,
  acao TEXT NOT NULL,
  detalhe TEXT NOT NULL DEFAULT '',
  criado_em TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_produtos_status ON produtos(status);
CREATE INDEX IF NOT EXISTS idx_avaliacoes_produto ON avaliacoes(produto_id, status);
CREATE INDEX IF NOT EXISTS idx_sessoes_usuario ON sessoes(usuario_id);
"""


def agora() -> str:
    return datetime.now(timezone.utc).isoformat(timespec="seconds")


def conectar() -> sqlite3.Connection:
    conexao = sqlite3.connect(DB_PATH)
    conexao.row_factory = sqlite3.Row
    conexao.execute("PRAGMA foreign_keys = ON")
    return conexao


def consultar(sql: str, params=()) -> list:
    with conectar() as c:
        return [dict(r) for r in c.execute(sql, params).fetchall()]


def um(sql: str, params=()):
    with conectar() as c:
        linha = c.execute(sql, params).fetchone()
        return dict(linha) if linha else None


def executar(sql: str, params=()) -> int:
    with conectar() as c:
        cur = c.execute(sql, params)
        c.commit()
        return cur.lastrowid


CATEGORIAS = [
    ("bolsas", "Bolsas", 1),
    ("mesa", "Mesa & cozinha", 2),
    ("decoracao", "Decoração", 3),
    ("kits", "Kits presente", 4),
]

PRODUTOS = [
    ("bolsa-stitch-terracota", "Bolsa Stitch Terracota", "Ponto apertado, alça reforçada e forro de algodão. 24 × 18 cm.", "bolsas", 189, None, 1, "Mais pedida", 4.9, 62, 980, "25469611", "Bolsa de crochê em algodão cru com acabamento marrom, apoiada na grama"),
    ("bolsa-palha-mare", "Bolsa Palha Maré", "Trançado à mão, alças em couro e forro removível. 32 × 26 cm.", "bolsas", 159, None, 0, "", 4.8, 41, 870, "5591743", "Bolsa de palha trançada com alça de corda sobre areia clara"),
    ("bolsa-ponto-jasmim", "Bolsa Ponto Jasmim", "Ponto floral, fechamento em botão e cor à sua escolha.", "bolsas", 169, None, 0, "", 4.7, 28, 760, "38791655", "Bolsas de crochê em tons naturais penduradas ao ar livre"),
    ("sousplat-duna", "Sousplat Duna", "Par de sousplats redondos, 34 cm, em crochê firme.", "mesa", 89, None, 1, "Novo", 4.9, 73, 1250, "32112422", "Sousplat redondo de crochê em tom areia sob xícara de café"),
    ("cesto-onda", "Cesto Onda", "Cesto redondo e firme, 28 cm de diâmetro, com alças.", "mesa", 129, None, 0, "", 4.8, 35, 690, "10554836", "Cestos de fibra natural com tecidos dobrados dentro"),
    ("descanso-norte", "Descanso de Panela Norte", "Par de descansos grossos, 20 cm, laváveis à mão.", "mesa", 79, None, 0, "", 4.6, 22, 520, "4554335", "Descanso redondo de fibra natural trançada sobre fundo branco"),
    ("almofada-trama-crua", "Almofada Trama Crua", "Capa em crochê rendado com zíper invisível. Enchimento à parte.", "decoracao", 119, None, 1, "", 4.7, 31, 610, "2959583", "Cama acolhedora com almofadas de textura, manta e plantas"),
    ("cachepo-raiz", "Cachepô Raiz", "Capinha de vaso para plantas de até 15 cm, com corda de pendurar.", "decoracao", 69, None, 0, "", 4.5, 18, 480, "15228303", "Cachepô de macramê com planta pendurada em parede clara"),
    ("kit-cafe-manha", "Kit Café da Manhã", "2 sousplats, par de descansos e cartão à mão em caixa kraft.", "kits", 239, None, 0, "Presente", 5.0, 26, 900, "34972177", "Presente embrulhado em papel kraft com fita dourada sobre mesa"),
    ("kit-banheiro-calmo", "Kit Banheiro Calmo", "Dois potes de crochê para hastes e algodão, com tampa de madeira.", "kits", 189, None, 0, "", 4.8, 19, 540, "5264802", "Potes de crochê brancos com algodão em prateleira clara"),
    ("manta-ombro-aurora", "Manta de Ombro Aurora", "Manta leve em fio de malha, 90 × 60 cm, tons sortidos.", "decoracao", 149, None, 0, "Edição limitada", 4.9, 14, 730, "10544565", "Manta de crochê listrada em tons de lilás e cru sobre banco de madeira"),
    ("necessaire-crua", "Necessaire Crua", "Fecho metálico, forro impermeável e alça de pulso. 20 × 12 cm.", "bolsas", 139, None, 0, "", 4.4, 12, 430, "33207480", "Bolsa pequena de crochê cru na mão, sob luz natural"),
]

CAMPANHAS = [
    ("Ponto a ponto", "Ver a coleção →", "Coleção", "7585570", "#vitrine", 4.9, 1),
    ("Bolsas que duram", "Ver bolsas →", "Favoritas", "25469611", "#vitrine", 4.8, 2),
    ("Textura à mesa", "Ver mesa →", "Mesa posta", "32112422", "#vitrine", 4.9, 3),
    ("Casa com afeto", "Ver decoração →", "Decoração", "2959583", "#vitrine", 4.7, 4),
    ("Para quem você gosta", "Ver kits →", "Presentes", "34972177", "#vitrine", 5.0, 5),
]

CONFIG_PADRAO = {
    "whatsapp": "5511999999999",
    "telefone_exibicao": "(11) 99999-9999",
    "email_contato": "contato@viasul.com.br",
    "aviso_frete": "Frete grátis acima de R$ 350 para todo o Brasil · peças feitas sob encomenda",
    "instagram": "https://instagram.com/",
    "facebook": "https://facebook.com/",
    "tiktok": "https://tiktok.com/",
    "x": "https://x.com/",
}


def url_imagem(codigo: str, largura: int) -> str:
    return f"https://images.pexels.com/photos/{codigo}/pexels-photo-{codigo}.jpeg?auto=compress&cs=tinysrgb&w={largura}"


def inicializar() -> None:
    with conectar() as c:
        c.executescript(SCHEMA)

    if um("SELECT COUNT(*) AS n FROM categorias")["n"] == 0:
        with conectar() as c:
            c.executemany("INSERT INTO categorias (slug, nome, ordem) VALUES (?, ?, ?)", CATEGORIAS)
            c.commit()

    if um("SELECT COUNT(*) AS n FROM produtos")["n"] == 0:
        with conectar() as c:
            for (slug, nome, desc, cat, pmin, pmax, nov, selo, nota, votos, visitas, img, alt) in PRODUTOS:
                cur = c.execute(
                    """INSERT INTO produtos
                       (slug, nome, descricao, categoria, preco_min, preco_max, novidade, selo,
                        nota, votos, visitas, status, criado_em, atualizado_em)
                       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'publicado', ?, ?)""",
                    (slug, nome, desc, cat, pmin, pmax, nov, selo, nota, votos, visitas, agora(), agora()),
                )
                c.execute(
                    "INSERT INTO produto_imagens (produto_id, arquivo, alt, ordem) VALUES (?, ?, ?, 0)",
                    (cur.lastrowid, url_imagem(img, 800), alt),
                )
            c.commit()

    if um("SELECT COUNT(*) AS n FROM campanhas")["n"] == 0:
        with conectar() as c:
            for (titulo, chamada, rotulo, img, destino, nota, ordem) in CAMPANHAS:
                c.execute(
                    """INSERT INTO campanhas (titulo, chamada, rotulo, imagem, destino, nota, ativo, ordem)
                       VALUES (?, ?, ?, ?, ?, ?, 1, ?)""",
                    (titulo, chamada, rotulo, url_imagem(img, 1200), destino, nota, ordem),
                )
            c.commit()

    for chave, valor in CONFIG_PADRAO.items():
        with conectar() as c:
            c.execute("INSERT OR IGNORE INTO config (chave, valor) VALUES (?, ?)", (chave, valor))
            c.commit()

    # admin inicial
    if um("SELECT COUNT(*) AS n FROM usuarios WHERE papel = 'admin'")["n"] == 0:
        import auth

        senha = os.environ.get("ADMIN_SENHA")
        if not senha:
            raise RuntimeError("ADMIN_SENHA não definida no ambiente. Defina no .env ou variável de ambiente.")
        if len(senha) < 16:
            raise RuntimeError("ADMIN_SENHA deve ter pelo menos 16 caracteres.")
        with conectar() as c:
            c.execute(
                """INSERT INTO usuarios (email, nome, whatsapp, senha_hash, papel, criado_em)
                   VALUES (?, ?, '', ?, 'admin', ?)""",
                ("admin@viasul.com.br", "Ateliê", auth.gerar_hash(senha), agora()),
            )
            c.commit()


def registrar(usuario_id, acao: str, detalhe: str = "") -> None:
    executar(
        "INSERT INTO auditoria (usuario_id, acao, detalhe, criado_em) VALUES (?, ?, ?, ?)",
        (usuario_id, acao, detalhe, agora()),
    )


if __name__ == "__main__":
    inicializar()
    print("Banco criado em", DB_PATH)
