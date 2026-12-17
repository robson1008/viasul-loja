# Viasul

Loja artesanal com vitrine, cadastro de cliente, área da conta e painel administrativo.

## Rodar

```powershell
python server.py
```

- Site: http://localhost:5173
- Painel: http://localhost:5173/admin
- Admin inicial: `admin@viasul.com.br` / `atelie123` (troque com a variável `ADMIN_SENHA` antes do primeiro start)

O servidor é Python puro (biblioteca padrão), sem instalar nada. O banco é SQLite e nasce em `loja.db` na primeira execução, já populado com categorias, 12 peças, 5 campanhas e a configuração padrão.

## Arquivos

| Arquivo | Função |
|---|---|
| `server.py` | API JSON, sessão, upload de foto e arquivos estáticos |
| `db.py` | Esquema, dados iniciais e helpers do banco |
| `auth.py` | Hash de senha, sessões, link mágico e rate limit |
| `index.html`, `script.js`, `styles.css` | Vitrine |
| `peca.html`, `peca.js`, `peca.css` | Página da peça (galeria, cores, frete, avaliações) |
| `entrar.html`, `entrar.js` | Entrar e criar conta |
| `conta.html`, `conta.js`, `conta.css` | Minha conta |
| `admin.html`, `admin.js`, `admin.css` | Painel do ateliê |
| `loja.js` | Camada comum de API, sessão, preços e formatação |

`server.py` copia os arquivos públicos para `public/` a cada start. Edite os originais na raiz.

## O que o painel faz

- Cadastrar peça com foto (arraste por arquivo, até 5 MB, JPG/PNG/WebP/AVIF)
- Salvar rascunho, publicar, arquivar
- Definir foto de capa e apagar foto
- Aprovar e recusar avaliações
- Acompanhar pedidos e trocar o status
- Ativar e criar campanhas do carrossel
- Editar WhatsApp, e-mail, aviso do topo e redes sociais

Publicar exige foto, nome, categoria e preço.

## Estoque

Cada anúncio tem quantidade disponível, obrigatória no painel. Com 0, o card ganha selo "Esgotado", fica em cinza e o botão trava. O pedido valida e baixa o estoque, limitando a quantidade ao disponível.

## Frete

O cálculo na página da peça consulta o CEP no ViaCEP e estima valor e prazo pela região. Frete grátis acima de R$ 350. A tabela é interna e pode ser trocada por contrato real dos Correios.

## Página da peça

Cada card abre `/peca/<slug>`, com galeria, cor do fio, medida, quantidade, cálculo de frete, avaliações e peças relacionadas. A sacola da página envia o pedido combinado para o WhatsApp com cor e medida.

## Segurança

- Senhas com PBKDF2-SHA256 (210 mil iterações) e sal por usuário.
- Sessão em cookie `HttpOnly`, `SameSite=Lax`; marque `HTTPS=1` em produção para adicionar `Secure`.
- Toda rota `/api/admin` exige papel `admin`.
- Rate limit em cadastro, login, link mágico e avaliação.
- Upload valida tipo e tamanho; nome do arquivo é gerado no servidor.
- SQL sempre parametrizado.
- Registro de auditoria das alterações administrativas.

## Antes de publicar de verdade

1. Trocar o número de WhatsApp em Configurações.
2. Definir `ADMIN_SENHA` e trocar a senha do admin.
3. Servir com HTTPS e variável `HTTPS=1`.
4. Configurar envio real do link mágico (hoje ele aparece no terminal).
5. Fazer backup do `loja.db` e da pasta `uploads/`.
6. Revisar a política de privacidade.
