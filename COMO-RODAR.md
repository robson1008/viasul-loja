# Viasul — como rodar no seu PC

Projeto de loja artesanal em Python puro. Não precisa instalar biblioteca nenhuma:
só o Python.

## 1. Instalar Python (uma vez)

Baixe em https://www.python.org/downloads/ e, na primeira tela do instalador,
marque **"Add python.exe to PATH"** antes de clicar em Install.

Confira abrindo o PowerShell e digitando:

```powershell
python --version
```

Se aparecer a versão, está tudo certo.

## 2. Rodar

Abra o PowerShell nesta pasta e digite:

```powershell
python server.py
```

Deixe a janela aberta. Depois acesse:

- Site: http://localhost:5173
- Painel: http://localhost:5173/admin

## 3. Entrar no painel

- E-mail: `admin@viasul.com.br`
- Senha: `ZtmUzzmGKNOt6sr4XN0eqgEb!`

Para parar o site, feche a janela do PowerShell ou aperte Ctrl+C.

## Detalhes

- O banco `loja.db` nasce sozinho na primeira execução, já com categorias,
  peças de demonstração e as configurações padrão.
- A pasta `public/` também é gerada automaticamente pelo servidor.
- Fotos enviadas pelo painel ficam em `uploads/` e são servidas pelo próprio site.
- Para trocar WhatsApp, e-mail, redes e aviso do topo, use o painel em
  Configurações. Também vale editar o arquivo `.env`.
- Antes de publicar de verdade: troque a senha do admin e o número do WhatsApp.
- O README traz o mapa dos arquivos e anotações de segurança.

## Publicar na internet (opcional)

Para mostrar o site fora da sua máquina, instale o cloudflared
(https://developers.cloudflare.com/cloudflare-one/connections/connect-networks/downloads/)
e rode, em outra janela:

```powershell
cloudflared tunnel --url http://127.0.0.1:5173
```

Ele devolve um endereço `https://...trycloudflare.com` que funciona enquanto o PC
estiver ligado.
