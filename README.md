# Sentinela - versão corrigida

## Rodar localmente
1. Instale o Node.js.
2. Abra o terminal nesta pasta.
3. Execute `npm install`.
4. Execute `npm start`.
5. Abra `http://localhost:3000`.

## Logins existentes
- Atendimento: `atendimento` / `123`
- Triagem: `triagem` / `123`
- Médico: `medico` / `123`

## Correções principais
- Backend local e API usam a mesma implementação.
- Rotas `/pacientes`, `/tv/chamar` e `/tv/chamada` implementadas.
- TV corrigida.
- Fluxo de paciente usa ID nos novos registros.
- Status é atualizado entre atendimento, triagem e consulta.
- URLs do frontend são relativas (sem localhost fixo).
- Validação básica de formulários.
- CSS simples e responsivo em `frontend/css/style.css`.
- Dados antigos do `backend/db.json` foram preservados.

Observação: `db.json` é adequado para execução local/protótipo. Em hospedagem serverless como Vercel, use um banco persistente para produção.
