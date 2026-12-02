document.addEventListener("DOMContentLoaded", function () {
    var tipoAtual = "doador";
    var tabDoador = document.getElementById("tabDoador");
    var tabColetor = document.getElementById("tabColetor");
    var titulo = document.getElementById("loginTitulo");
    var texto = document.getElementById("loginTexto");
    var label = document.getElementById("labelIdentificador");
    var identificador = document.getElementById("identificador");
    var senha = document.getElementById("senha");
    var lembrar = document.getElementById("lembrar");
    var link = document.getElementById("linkCadastro");
    var form = document.getElementById("formLogin");

    var textos = {
        doador: {
            titulo: "Acesse sua conta",
            texto: "Entre para gerenciar seus materiais e solicitar coletas.",
            label: "E-mail ou telefone",
            placeholder: "voce@email.com ou (11) 99999-9999",
            link: "Criar conta de doador",
            href: "cadastro-doador.html",
        },
        coletor: {
            titulo: "Acesse sua conta de coletor",
            texto: "Entre para gerenciar suas coletas e materiais.",
            label: "CPF ou e-mail",
            placeholder: "000.000.000-00 ou voce@email.com",
            link: "Criar conta de coletor",
            href: "cadastro-coletor.html",
        },
    };

    function preencherLembrado() {
        var salvo;

        try {
            salvo = JSON.parse(localStorage.getItem(DB_KEYS.lembrar));
        } catch (e) {
            salvo = null;
        }

        identificador.value =
            salvo && salvo.tipo === tipoAtual ? salvo.identificador : "";

        lembrar.checked = !!(salvo && salvo.tipo === tipoAtual);
    }

    function selecionarTipo(tipo) {
        tipoAtual = tipo;

        var atual = textos[tipo];

        titulo.textContent = atual.titulo;
        texto.textContent = atual.texto;
        label.textContent = atual.label;
        identificador.placeholder = atual.placeholder;
        link.textContent = atual.link;
        link.href = atual.href;

        tabDoador.classList.toggle("active", tipo === "doador");
        tabColetor.classList.toggle("active", tipo === "coletor");

        tabDoador.setAttribute("aria-selected", String(tipo === "doador"));
        tabColetor.setAttribute("aria-selected", String(tipo === "coletor"));

        limparErros(form);
        esconderAlerta();
        preencherLembrado();
    }

    tabDoador.addEventListener("click", function () {
        selecionarTipo("doador");
    });

    tabColetor.addEventListener("click", function () {
        selecionarTipo("coletor");
    });

    preencherLembrado();

    var msg = sessionStorage.getItem("ecomaps_msg");

    if (msg) {
        mostrarAlerta(msg, "sucesso");
        sessionStorage.removeItem("ecomaps_msg");

        var msgTipo = sessionStorage.getItem("ecomaps_msg_tipo");

        if (msgTipo) {
            selecionarTipo(msgTipo);
        }

        sessionStorage.removeItem("ecomaps_msg_tipo");
    }

    form.addEventListener("submit", async function (event) {
        event.preventDefault();

        limparErros(form);
        esconderAlerta();

        var id = identificador.value.trim();
        var pass = senha.value;

        if (!id) {
            mostrarErro(
                "identificador",
                "erroIdentificador",
                "Informe seu " + textos[tipoAtual].label.toLowerCase() + "."
            );
        }

        if (!pass) {
            mostrarErro("senha", "erroSenha", "Informe sua senha.");
        }

        if (!id || !pass) return;

        try {
            var resposta = await fetch(ecomapApiUrl("/api/login"), {
                method: "POST",
                credentials: "include",
                headers: {
                    "Content-Type": "application/json"
                },
                body: JSON.stringify({
                    identificador: id,
                    senha: pass,
                    tipo: tipoAtual
                })
            });

            var resultado = await resposta.json();

            if (!resposta.ok) {
                mostrarAlerta(
                    resultado.erro ||
                    "E-mail, telefone, CPF ou senha incorretos.",
                    "erro"
                );

                return;
            }
// Mantém a opção "lembrar de mim"
if (lembrar.checked) {
    localStorage.setItem(
        DB_KEYS.lembrar,
        JSON.stringify({
            tipo: tipoAtual,
            identificador: id
        })
    );
} else {
    localStorage.removeItem(DB_KEYS.lembrar);
}

// Salva a sessão no formato esperado pelo dashboard.js
sessaoSalvar({
    id: resultado.usuario.id,
    nome: resultado.usuario.nome,
    tipo: resultado.usuario.tipo
});

// Salva o usuário no armazenamento esperado pelo painel
var chaveUsuario =
    tipoAtual === "coletor"
        ? DB_KEYS.coletores
        : DB_KEYS.doadores;

var usuarios = dbLer(chaveUsuario);

var usuarioAtualizado = {
    id: resultado.usuario.id,
    nome: resultado.usuario.nome,
    email: resultado.usuario.email || id,
    telefone: resultado.usuario.telefone || "",
    cpf: resultado.usuario.cpf || "",
    endereco: resultado.usuario.endereco || "",
    estadoCivil: resultado.usuario.estadoCivil || ""
};
var indiceUsuario = usuarios.findIndex(function (u) {
    return String(u.id) === String(resultado.usuario.id);
});
if (indiceUsuario === -1) usuarios.push(usuarioAtualizado);
else usuarios[indiceUsuario] = Object.assign({}, usuarios[indiceUsuario], usuarioAtualizado);
dbSalvar(chaveUsuario, usuarios);

// Abre o painel correspondente
window.location.href =
    tipoAtual === "coletor"
        ? "dashboard-coletor.html"
        : "dashboard-doador.html";

        } catch (erro) {
            console.error(erro);

            mostrarAlerta(
                "Não foi possível conectar ao servidor.",
                "erro"
            );
        }
    });
});
