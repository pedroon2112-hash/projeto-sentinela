
const express = require("express");
const fs = require("fs");
const path = require("path");
const cors = require("cors");

const app = express();

app.use(express.json());
app.use(cors());

app.use(express.static(path.join(__dirname, "..")));
app.use("/img", express.static(path.join(__dirname, "../img")));

const DB_FILE = path.join(__dirname, "db.json");

function readDB() {
    if (!fs.existsSync(DB_FILE)) {
        return {
            usuarios: [], pacientes: [], triagens: [],
            consultas: [], estoque: [], movimentacoes: []
        };
    }
    const db = JSON.parse(fs.readFileSync(DB_FILE));
    db.usuarios ||= [];
    db.pacientes ||= [];
    db.triagens ||= [];
    db.consultas ||= [];
    db.estoque ||= [];
    db.movimentacoes ||= [];
    return db;
}

function writeDB(data) {
    fs.writeFileSync(DB_FILE, JSON.stringify(data, null, 2));
}

// Garantir a criação do administrador geral na inicialização
{
    const dbInicial = readDB();
    const pedroExiste = dbInicial.usuarios.some(u =>
        String(u.usuario || "").trim().toLowerCase() === "pedro"
    );

    if (!pedroExiste) {
        dbInicial.usuarios.push({
            id: Date.now(),
            usuario: "Pedro",
            senha: String.fromCharCode(49, 50, 51),
            tipo: "admin_geral"
        });
        writeDB(dbInicial);
    }
}

function registrarMovimentacao(db, dados) {
    db.movimentacoes ||= [];
    const movimentacao = {
        id: Date.now() + db.movimentacoes.length,
        tipo: dados.tipo,
        nome: dados.nome,
        qtd: Math.abs(Number(dados.quantidade) || 0),
        unidade: dados.unidade || "unidades",
        responsavel: dados.responsavel || "Sistema",
        observacao: dados.observacao || "",
        createdAt: new Date().toISOString()
    };
    db.movimentacoes.unshift(movimentacao);
    return movimentacao;
}

// ==============================
// ALMOXARIFADO
// ==============================

// Listar estoque
app.get("/estoque", (req, res) => {
    const db = readDB();
    res.json(db.estoque);
});

// Histórico permanente de movimentações
app.get("/movimentacoes", (req, res) => {
    const db = readDB();
    res.json(db.movimentacoes || []);
});

// Cadastrar entrada de medicamento/produto
app.post("/entrada", (req, res) => {
    const db = readDB();
    const { nome, quantidade, unidade, categoria } = req.body;
    const qtd = Number(quantidade);

    if (!String(nome || "").trim() || !unidade || !categoria ||
        !Number.isInteger(qtd) || qtd <= 0) {
        return res.status(400).json({ error: "Preencha todos os campos corretamente." });
    }

    const medicamento = {
        id: Date.now(),
        nome: String(nome).trim(),
        quantidade: qtd,
        unidade,
        categoria,
        createdAt: new Date().toISOString()
    };

    db.estoque.push(medicamento);
    registrarMovimentacao(db, {
        tipo: "Entrada", nome: medicamento.nome, quantidade: qtd,
        unidade, responsavel: req.body.responsavel, observacao: req.body.observacao
    });
    writeDB(db);

    res.status(201).json({ message: "Produto cadastrado com sucesso!", medicamento });
});


// Atualizar quantidade do estoque
app.patch("/estoque/:id", (req, res) => {
    const db = readDB();
    const id = Number(req.params.id);
    const quantidade = Number(req.body.quantidade);
    const medicamento = db.estoque.find(item => item.id === id);

    if (!medicamento) {
        return res.status(404).json({ error: "Produto não encontrado." });
    }
    if (!Number.isInteger(quantidade) || quantidade === 0) {
        return res.status(400).json({ error: "Quantidade inválida." });
    }
    if (medicamento.quantidade + quantidade < 0) {
        return res.status(400).json({ error: "Estoque insuficiente." });
    }

    medicamento.quantidade += quantidade;
    registrarMovimentacao(db, {
        tipo: quantidade > 0 ? "Reposição" : "Retirada",
        nome: medicamento.nome,
        quantidade: Math.abs(quantidade),
        unidade: medicamento.unidade,
        responsavel: req.body.responsavel,
        observacao: req.body.observacao
    });
    writeDB(db);

    res.json({ message: "Estoque atualizado com sucesso!", medicamento });
});

// Excluir produto do estoque
app.delete("/estoque/:id", (req, res) => {
    const db = readDB();
    const id = Number(req.params.id);
    const indice = db.estoque.findIndex(item => item.id === id);

    if (indice === -1) {
        return res.status(404).json({ error: "Produto não encontrado." });
    }

    const medicamento = db.estoque[indice];
    const possuiPrescricaoPendente = db.consultas.some(consulta =>
        consulta.status !== "finalizado" &&
        (
            Number(consulta.medicamentoId) === id ||
            (
                !consulta.medicamentoId &&
                String(consulta.medicacao || "").trim().toLowerCase() ===
                String(medicamento.nome || "").trim().toLowerCase()
            )
        )
    );

    if (possuiPrescricaoPendente) {
        return res.status(409).json({
            error: "Não é possível excluir este medicamento: existe uma prescrição pendente vinculada a ele."
        });
    }

    registrarMovimentacao(db, {
        tipo: "Exclusão de item",
        nome: medicamento.nome,
        quantidade: Number(medicamento.quantidade) || 0,
        unidade: medicamento.unidade,
        responsavel: req.body?.responsavel || "Almoxarifado",
        observacao: "Item removido do cadastro do estoque."
    });

    db.estoque.splice(indice, 1);
    writeDB(db);

    res.json({
        message: "Produto removido com sucesso!",
        medicamento
    });
});

// LOGIN
app.post("/login", (req, res) => {
  const db = readDB();

  const user = db.usuarios.find(u =>
    u.usuario === req.body.usuario &&
    u.senha === req.body.senha
  );

  if (!user) {
    return res.status(401).json({
      erro: "Login inválido"
    });
  }

  res.json(user);
});

// ATENDIMENTO
app.post("/atendimento", (req, res) => {
  const db = readDB();

  const paciente = {
    id: Date.now(),
    nome: req.body.nome,
    cpf: req.body.cpf,
    tipo: req.body.tipo,
    status: "triagem",
    createdAt: new Date()
  };

  db.pacientes.push(paciente);
  writeDB(db);

  res.json(paciente);
});

// TRIAGEM
app.post("/triagem", (req, res) => {
  const db = readDB();

  let risco = req.body.risco;

  if (req.body.temperatura >= 39) {
    risco = "vermelho";
  } else if (req.body.temperatura >= 38) {
    risco = "amarelo";
  } else if (!risco) {
    risco = "verde";
  }

  const triagem = {
    id: Date.now(),
    nome: req.body.nome,
    pacienteId: Number(req.body.pacienteId) || null,
    sintoma: req.body.sintoma,
    temperatura: req.body.temperatura,
    alergia: req.body.alergia,
    observacao: req.body.observacao,
    risco,
    status: "aguardando_medico",
    createdAt: new Date()
  };

  db.triagens.push(triagem);

  const paciente = db.pacientes.find(
    p => p.id === triagem.pacienteId
  );

  if (paciente) {
    paciente.status = "aguardando_medico";
  }

  writeDB(db);
  res.json(triagem);
});

// LISTAR TRIAGENS
app.get("/triagens", (_req, res) => {
  const triagens = readDB().triagens
    .filter(t => !t.status || t.status === "aguardando_medico")
    .map(t => ({
      ...t,
      sintoma: t.sintoma || t.sintomas || "",
      temperatura: t.temperatura ?? t.temp ?? ""
    }));

  res.json(triagens);
});

// LISTAR MEDICAMENTOS CADASTRADOS NO ALMOXARIFADO
app.get("/lista-medicacoes", (req, res) => {
  const db = readDB();
  res.json(db.estoque.map(item => ({
    id: item.id,
    nome: item.nome,
    quantidade: Number(item.quantidade) || 0,
    unidade: item.unidade || "unidades",
    categoria: item.categoria || ""
  })));
});

// PRESCRIÇÃO MÉDICA VINCULADA AO ESTOQUE
app.post("/consulta", (req, res) => {
  const db = readDB();
  const triagemId = Number(req.body.triagemId) || null;
  const triagem = triagemId ? db.triagens.find(t => t.id === triagemId) : null;
  const paciente = String(req.body.paciente || triagem?.nome || "").trim();
  const diagnostico = String(req.body.diagnostico || "").trim();
  const medicamentoId = Number(req.body.medicamentoId);
  const quantidade = Number(req.body.quantidade);
  const medicamento = db.estoque.find(item => item.id === medicamentoId);
  const obs = String(req.body.obs || "").trim();

  if (!paciente) return res.status(400).json({ erro: "Selecione um paciente." });
  if (!diagnostico) return res.status(400).json({ erro: "Informe o diagnóstico." });
  if (!medicamento) {
    return res.status(400).json({ erro: "Selecione um medicamento cadastrado no Almoxarifado." });
  }
  if (!Number.isInteger(quantidade) || quantidade <= 0) {
    return res.status(400).json({ erro: "Informe uma quantidade válida para a medicação." });
  }

  const consulta = {
    id: Date.now(),
    triagemId,
    pacienteId: triagem?.pacienteId || null,
    paciente,
    diagnostico,
    medicamentoId: medicamento.id,
    medicacao: medicamento.nome,
    quantidade,
    unidade: medicamento.unidade || "unidades",
    obs,
    status: "prescrito",
    createdAt: new Date().toISOString()
  };

  db.consultas.push(consulta);
  if (triagem) triagem.status = "atendido";

  if (triagem?.pacienteId) {
    const p = db.pacientes.find(item => item.id === triagem.pacienteId);
    if (p) p.status = "medicacao";
  }

  writeDB(db);
  res.status(201).json(consulta);
});

// PRESCRIÇÕES PENDENTES COM SITUAÇÃO DO ESTOQUE
app.get("/medicacoes", (req, res) => {
  const db = readDB();
  const medicacoes = db.consultas
    .filter(c => c.medicacao && c.status !== "finalizado")
    .map(c => {
      const medicamento = db.estoque.find(item =>
        item.id === Number(c.medicamentoId)
      ) || db.estoque.find(item =>
        String(item.nome || "").trim().toLowerCase() ===
        String(c.medicacao || "").trim().toLowerCase()
      );
      const quantidade = Number(c.quantidade) > 0 ? Number(c.quantidade) : 1;

      return {
        ...c,
        medicamentoId: medicamento?.id || c.medicamentoId || null,
        medicamentoVinculado: Boolean(medicamento),
        estoqueQuantidade: medicamento ? Number(medicamento.quantidade) || 0 : null,
        estoqueUnidade: medicamento?.unidade || c.unidade || "unidades",
        estoqueDisponivel: Boolean(medicamento) &&
          Number(medicamento.quantidade) >= quantidade,
        quantidade
      };
    });
  res.json(medicacoes);
});

// FINALIZAÇÃO: BAIXA AUTOMÁTICA E HISTÓRICO DE SAÍDA
app.patch("/medicacoes/:id/finalizar", (req, res) => {
  const db = readDB();
  const consulta = db.consultas.find(c => c.id === Number(req.params.id));

  if (!consulta) return res.status(404).json({ erro: "Prescrição não encontrada." });
  if (consulta.status === "finalizado") {
    return res.status(400).json({ erro: "Esta medicação já foi finalizada." });
  }

  let medicamento = db.estoque.find(item => item.id === Number(consulta.medicamentoId));
  if (!medicamento) {
    medicamento = db.estoque.find(item =>
      String(item.nome || "").trim().toLowerCase() ===
      String(consulta.medicacao || "").trim().toLowerCase()
    );
  }

  if (!medicamento) {
    return res.status(409).json({
      erro: "Esta prescrição não está vinculada a um medicamento do Almoxarifado. É necessária uma nova prescrição."
    });
  }

  const quantidade = Number(consulta.quantidade) > 0 ? Number(consulta.quantidade) : 1;
  if (Number(medicamento.quantidade) < quantidade) {
    return res.status(409).json({
      erro: "Estoque insuficiente. Disponível: " + medicamento.quantidade +
        " " + (medicamento.unidade || "unidades") + ". Necessário: " + quantidade + "."
    });
  }

  medicamento.quantidade -= quantidade;
  consulta.medicamentoId = medicamento.id;
  consulta.quantidade = quantidade;
  consulta.unidade = medicamento.unidade || consulta.unidade || "unidades";
  consulta.status = "finalizado";
  consulta.finalizadoAt = new Date().toISOString();

  registrarMovimentacao(db, {
    tipo: "Saída por medicação",
    nome: medicamento.nome,
    quantidade,
    unidade: medicamento.unidade,
    responsavel: req.body.responsavel || "Setor de Medicações",
    observacao: "Paciente: " + (consulta.paciente || "Não identificado") +
      " | Prescrição #" + consulta.id
  });

  const paciente = db.pacientes.find(p => p.id === consulta.pacienteId);
  if (paciente) paciente.status = "finalizado";

  writeDB(db);
  res.json({
    mensagem: "Medicação finalizada e estoque atualizado.",
    estoqueRestante: medicamento.quantidade,
    medicamento: medicamento.nome
  });
});

// LISTAR USUÁRIOS
app.get("/usuarios", (req, res) => {
  const db = readDB();

  res.json(db.usuarios);
});

// CADASTRAR USUÁRIO
app.post("/usuarios", (req, res) => {
  const db = readDB();

  const { usuario, senha, tipo } = req.body;

  if (!usuario || !senha || !tipo) {
    return res.status(400).json({
      erro: "Preencha todos os campos"
    });
  }

  if (db.usuarios.some(u => u.usuario === usuario)) {
    return res.status(400).json({
      erro: "Usuário já cadastrado"
    });
  }

const tiposPermitidos = [
  "triagem",
  "medico",
  "atendimento",
  "medicacoes",
  "almoxarifado",
  "admin_geral"
];

if (!tiposPermitidos.includes(tipo)) {
  return res.status(400).json({
    erro: "Tipo de usuário inválido"
  });
}

  db.usuarios.push({
    id: Date.now(),
    usuario,
    senha,
    tipo
  });


  writeDB(db);

  res.status(201).json({
    mensagem: "Usuário cadastrado com sucesso!"
  });
});

// CHAMAR PACIENTE NA TV
app.post("/tv/chamar", (req, res) => {
  const db = readDB();

  const paciente = db.pacientes.find(
    p => p.id === Number(req.body.pacienteId)
  );

  if (!paciente) {
    return res.status(404).json({
      erro: "Paciente não encontrado."
    });
  }

  db.tv ||= { chamada: null, historico: [] };
  db.tv.historico ||= [];

  if (db.tv.chamada) {
    db.tv.historico.unshift(db.tv.chamada);
  }

  db.tv.historico = db.tv.historico.slice(0, 10);

  db.tv.chamada = {
    id: Date.now(),
    pacienteId: paciente.id,
    paciente: paciente.nome,
    localTipo: req.body.localTipo || "GUICHÊ",
    localNumero: req.body.localNumero || "01",
    createdAt: new Date()
  };

  writeDB(db);
  res.json(db.tv.chamada);
});

app.get("/tv/chamada", (req, res) => {
  const db = readDB();

  res.json(
    db.tv || { chamada: null, historico: [] }
  );
});

// EXCLUIR PACIENTE E SEUS REGISTROS
app.delete("/pacientes/:id", (req, res) => {
  const db = readDB();
  const id = Number(req.params.id);

  const paciente = db.pacientes.find(
    p => p.id === id
  );

  if (!paciente) {
    return res.status(404).json({
      erro: "Paciente não encontrado."
    });
  }

  // Registros antigos não possuem pacienteId: nesses casos, usa-se o nome.
  const relacionado = registro =>
    registro.pacienteId === id ||
    (
      registro.pacienteId == null &&
      (
        registro.nome === paciente.nome ||
        registro.paciente === paciente.nome
      )
    );

  const triagensExcluidas = db.triagens
    .filter(relacionado)
    .map(t => t.id);

  db.pacientes = db.pacientes.filter(
    p => p.id !== id
  );

  db.triagens = db.triagens.filter(
    t => !relacionado(t)
  );

  db.consultas = db.consultas.filter(
    c =>
      !relacionado(c) &&
      !triagensExcluidas.includes(c.triagemId)
  );

  if (db.tv) {
    if (
      db.tv.chamada &&
      relacionado(db.tv.chamada)
    ) {
      db.tv.chamada = null;
    }

    db.tv.historico = (db.tv.historico || [])
      .filter(c => !relacionado(c));
  }

  writeDB(db);

  res.json({
    mensagem: "Paciente e registros excluídos."
  });
});

// LISTAR PACIENTES
app.get("/pacientes", (_req, res) => {
  res.json(readDB().pacientes);
});

// REMOVER PACIENTE DA FILA MÉDICA
app.delete("/triagens/:id", (req, res) => {
  const db = readDB();
  const id = Number(req.params.id);

  const triagem = db.triagens.find(
    t => t.id === id
  );

  if (!triagem) {
    return res.status(404).json({
      erro: "Paciente não encontrado na fila médica."
    });
  }

  if (triagem.status !== "aguardando_medico") {
    return res.status(400).json({
      erro: "Paciente não está aguardando atendimento médico."
    });
  }

  // Remove somente da fila médica, preservando o registro
  triagem.status = "removido_fila_medica";

  writeDB(db);

  res.json({
    mensagem: "Paciente removido da fila médica."
  });
});

// START
const PORT = process.env.PORT || 3000;

app.listen(PORT, () => {
  console.log(`🏥 Hospital Pro rodando na porta ${PORT}`);
});
