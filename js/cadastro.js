document.addEventListener("DOMContentLoaded", function () {
  var form = document.querySelector("#formDoador, #formColetor");
  if (!form) return;
  var coletor = form.id === "formColetor";
  var telefone = document.getElementById("telefone");
  var cpf = document.getElementById("cpf");
  aplicarMascara(telefone, mascaraTelefone);
  aplicarMascara(cpf, mascaraCPF);
form.addEventListener("submit", async function (event) {
    event.preventDefault();
    limparErros(form);
    esconderAlerta();
    var nome = document.getElementById("nome").value.trim();
    var email = document.getElementById("email").value.trim();
    var endereco = document.getElementById("endereco").value.trim();
    var senha = document.getElementById("senha").value;
    var senha2 = document.getElementById("senha2").value;
    var tel = telefone.value.trim();
    var cpfValor = cpf ? cpf.value.trim() : "";
    var estadoCivil = document.getElementById("estadoCivil");
    var ok = true;
    if (nome.length < 3) {
      mostrarErro("nome", "erroNome", "Informe seu nome completo.");
      ok = false;
    }
    if (!telefoneValido(tel)) {
      mostrarErro("telefone", "erroTelefone", "Informe um telefone valido.");
      ok = false;
    }
    if (!emailValido(email)) {
      mostrarErro("email", "erroEmail", "Informe um e-mail valido.");
      ok = false;
    }
    if (!endereco) {
      mostrarErro("endereco", "erroEndereco", "Informe seu endereco.");
      ok = false;
    }
    if (coletor && !cpfValido(cpfValor)) {
      mostrarErro("cpf", "erroCpf", "Informe um CPF valido.");
      ok = false;
    }
    if (coletor && !estadoCivil.value) {
      mostrarErro(
        "estadoCivil",
        "erroEstadoCivil",
        "Selecione seu estado civil.",
      );
      ok = false;
    }
    if (senha.length < 6) {
      mostrarErro(
        "senha",
        "erroSenha",
        "A senha precisa ter pelo menos 6 caracteres.",
      );
      ok = false;
    }
    if (senha !== senha2) {
      mostrarErro("senha2", "erroSenha2", "As senhas nao coincidem.");
      ok = false;
    }
    if (!ok) return;
    var tipo = coletor ? "coletor" : "doador";

try {

    var resposta = await fetch(ecomapApiUrl("/api/cadastro"), {
        method: "POST",
        credentials: "include",

        headers: {
            "Content-Type": "application/json"
        },

        body: JSON.stringify({
            nome: nome,
            email: email,
            telefone: tel,
            cpf: cpfValor,
            endereco: endereco,
            estadoCivil: estadoCivil ? estadoCivil.value : "",
            senha: senha,
            tipo: tipo
        })
    });

    var resultado = await resposta.json();

    if (!resposta.ok) {

        mostrarAlerta(
            resultado.erro || "Não foi possível realizar o cadastro.",
            "erro"
        );

        return;
    }

    localStorage.setItem(
        DB_KEYS.lembrar,
        JSON.stringify({
            tipo: tipo,
            identificador: email
        })
    );

    mostrarAlerta(
        "Cadastro realizado com sucesso!",
        "sucesso"
    );

    setTimeout(function () {

        window.location.href =
            "login.html";

    }, 1000);

} catch (erro) {

    console.error(erro);

    mostrarAlerta(
        "Não foi possível conectar ao servidor.",
        "erro"
    );
}
  });
});
