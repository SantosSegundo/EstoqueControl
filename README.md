# EstoqueControl

Painel da São Paulo Tintas para acompanhar estoque e entregas. Feito com React, TypeScript, Vite e Tailwind CSS.

- **Estoque** — combine marca e urgência, compare o saldo físico ao de provisão e confira a falta até o mínimo e os dias sem saldo.
- **Entregas** — cadastre cliente, DAV, endereço, região, horário e observações. Consulte por horário na Agenda ou agrupe na aba Por região.

- **Financeiro** — cadastre receitas e despesas em reais, com categoria, vencimento e data de pagamento ou recebimento. Edite, exclua e filtre lançamentos; acompanhe o saldo realizado por período e os valores pendentes. Lançamentos são manuais, sem vínculo automático com pedidos. O saldo não inclui saldo inicial.

## Como executar

Com Node.js LTS instalado, execute na pasta do projeto:

```powershell
npm.cmd install
npm.cmd run dev
```

Abra o endereço exibido no terminal. Para validar o TypeScript e gerar a versão de produção em `dist/`, execute `npm.cmd run build`.

O painel inicia com dados fictícios. As alterações são gravadas no navegador que estiver em uso.

O financeiro também usa armazenamento local do navegador e começa vazio. Não é um banco de dados compartilhado entre usuários ou dispositivos; não há autenticação nem backup automático.
