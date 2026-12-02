import json
import os
import tempfile
import time
from pathlib import Path
from urllib.parse import urlencode, urlsplit
from urllib.request import Request, urlopen

import psycopg
from dotenv import load_dotenv
from flask import Flask, jsonify, request, send_from_directory, session
from werkzeug.security import generate_password_hash, check_password_hash

from ai import (
    CHAT_INSTRUCTIONS,
    analisar_imagem,
    get_openai_client,
)

from database import conectar, criar_tabelas

# ---------------------------------------------------------
# ---------------------------------------------------------
# CONFIGURAÇÃO
# ---------------------------------------------------------

BASE_DIR = Path(__file__).resolve().parent

load_dotenv(BASE_DIR / ".env")
load_dotenv(BASE_DIR.parent / ".env")


PROJECT_ROOT = BASE_DIR.parent

app = Flask(__name__)
_geocode_cache = {}
_last_geocode_request = 0.0


@app.after_request
def permitir_frontend_local(response):
    """Permite ao Live Server local acessar a API Flask durante o desenvolvimento."""
    origem = request.headers.get("Origin", "")
    parsed = urlsplit(origem)
    if parsed.scheme in ("http", "https") and parsed.hostname in ("localhost", "127.0.0.1"):
        response.headers["Access-Control-Allow-Origin"] = origem
        response.headers["Access-Control-Allow-Credentials"] = "true"
        response.headers["Access-Control-Allow-Headers"] = "Content-Type"
        response.headers["Access-Control-Allow-Methods"] = "GET, POST, OPTIONS"
        response.headers["Vary"] = "Origin"
    return response

SECRET_KEY = os.getenv("SECRET_KEY")

if not SECRET_KEY and (
    os.getenv("RENDER") or os.getenv("FLASK_ENV") == "production"
):
    raise RuntimeError(
        "Configure SECRET_KEY nas variáveis de ambiente."
    )

app.secret_key = SECRET_KEY or "chave-local-desenvolvimento"


app.config["MAX_CONTENT_LENGTH"] = 10 * 1024 * 1024


# ---------------------------------------------------------
# ERROS
# ---------------------------------------------------------

def _error(message: str, status: int = 400):
    return jsonify({
        "erro": message
    }), status


@app.before_request
def inicializar_banco_quando_necessario():
    """Inicializa o esquema só nas rotas que dependem do banco."""
    rotas_com_banco = {"health", "cadastrar_usuario", "login", "listar_doacoes", "criar_doacao", "aceitar_doacao", "usuario_atual"}
    if request.endpoint not in rotas_com_banco:
        return None

    if app.config.get("DATABASE_INICIALIZADO"):
        return None

    try:
        criar_tabelas()
        app.config["DATABASE_INICIALIZADO"] = True
    except Exception:
        app.logger.exception("Falha ao inicializar o banco Neon")
        database_configurada = bool(os.getenv("DATABASE_URL"))
        return jsonify({
            "ok": False,
            "database_configurada": database_configurada,
            "database_ok": False,
            "database_erro": (
                "DATABASE_URL não está configurada."
                if not database_configurada
                else "Não foi possível conectar à Neon; consulte os logs do deploy."
            ),
            "openai_configurada": bool(os.getenv("OPENAI_API_KEY")),
        }), 503

    return None


# ---------------------------------------------------------
# HEALTH CHECK
# ---------------------------------------------------------

@app.get("/api/health")
def health():
    return jsonify({
        "ok": True,
        "database_configurada": bool(os.getenv("DATABASE_URL")),
        "database_ok": bool(app.config.get("DATABASE_INICIALIZADO")),
        "openai_configurada": bool(os.getenv("OPENAI_API_KEY")),
    })


# ---------------------------------------------------------
# TESTE DA OPENAI
# ---------------------------------------------------------

@app.get("/api/walle/status")
def walle_status():

    try:

        get_openai_client()

        return jsonify({
            "ok": True,
            "walle": "online",
            "openai": "configurada"
        })

    except Exception:

        return jsonify({
            "ok": False,
            "walle": "offline",
            "openai": "não configurada"
        }), 503


# ---------------------------------------------------------
# ANALISAR IMAGEM
# ---------------------------------------------------------

@app.post("/api/walle/analisar")
def analyze():

    image = request.files.get("imagem")

    if image is None or not image.filename:
        return _error(
            "Envie uma imagem no campo 'imagem'."
        )

    supported_types = {
        "image/jpeg",
        "image/png",
        "image/webp",
        "image/gif",
    }

    if image.mimetype not in supported_types:

        return _error(
            "Formato de imagem não suportado."
        )

    temporary_path = None

    try:

        with tempfile.NamedTemporaryFile(
            suffix=Path(image.filename).suffix.lower(),
            delete=False
        ) as temporary_file:

            image.save(temporary_file)

            temporary_path = temporary_file.name

        resultado = analisar_imagem(
            temporary_path
        )

        return jsonify(resultado)

    except Exception:

        app.logger.exception(
            "Falha ao analisar imagem"
        )

        return _error(
            "Não foi possível analisar a imagem. "
            "Verifique a configuração da IA e tente novamente.",
            502
        )

    finally:

        if temporary_path:

            Path(
                temporary_path
            ).unlink(
                missing_ok=True
            )


# ---------------------------------------------------------
# CONVERSA COM WALL-E
# ---------------------------------------------------------

@app.post("/api/walle/pergunta")
def question():

    body = request.get_json(
        silent=True
    ) or {}

    question_text = str(
        body.get("pergunta", "")
    ).strip()

    if not question_text:

        return _error(
            "Envie uma pergunta."
        )

    if len(question_text) > 4000:

        return _error(
            "A pergunta é muito grande."
        )

    try:

        client = get_openai_client()

        response = client.responses.create(

            model=os.getenv(
                "OPENAI_MODEL",
                "gpt-4o-mini"
            ),

            instructions=CHAT_INSTRUCTIONS,

            max_output_tokens=600,

            input=question_text,
        )

        resposta = response.output_text.strip()

        if not resposta:

            return _error(
                "A IA não retornou uma resposta.",
                502
            )

        return jsonify({
            "resposta": resposta
        })

    except Exception:

        app.logger.exception(
            "Falha ao responder pergunta"
        )

        return _error(
            "Não foi possível conectar ao WALL-E. "
            "Verifique se a API da OpenAI está configurada.",
            502
        )


# ---------------------------------------------------------
# AUTENTICAÇÃO
# ---------------------------------------------------------

@app.post("/api/cadastro")
def cadastrar_usuario():

    dados = request.get_json(silent=True) or {}

    nome = str(dados.get("nome", "")).strip()
    email = str(dados.get("email", "")).strip().lower()
    telefone = str(dados.get("telefone", "")).strip()
    endereco = str(dados.get("endereco", "")).strip()
    senha = str(dados.get("senha", ""))
    tipo = str(dados.get("tipo", "")).strip()

    cpf = str(dados.get("cpf", "")).strip()
    estado_civil = str(dados.get("estadoCivil", "")).strip()

    if not nome or not email or not telefone or not endereco or not senha:
        return _error(
            "Preencha todos os campos obrigatórios."
        )

    if tipo not in ("doador", "coletor"):
        return _error(
            "Tipo de usuário inválido."
        )

    if len(senha) < 6:
        return _error(
            "A senha precisa ter pelo menos 6 caracteres."
        )

    conexao = conectar()

    try:

        senha_hash = generate_password_hash(senha)

        cursor = conexao.execute("""
            INSERT INTO usuarios (
                nome,
                email,
                telefone,
                cpf,
                endereco,
                estado_civil,
                senha_hash,
                tipo
            )
            VALUES (%s, %s, %s, %s, %s, %s, %s, %s)
            RETURNING id
        """, (
            nome,
            email,
            telefone,
            cpf,
            endereco,
            estado_civil,
            senha_hash,
            tipo
        ))

        usuario_id = cursor.fetchone()["id"]
        conexao.commit()

        return jsonify({
            "ok": True,
            "id": usuario_id,
            "nome": nome,
            "tipo": tipo,
            "mensagem": "Cadastro realizado com sucesso."
        }), 201

    except psycopg.errors.UniqueViolation:

        return _error(
            "Já existe uma conta com este e-mail.",
            409
        )

    finally:
        conexao.close()



@app.post("/api/login")
def login():

    dados = request.get_json(silent=True) or {}

    identificador = str(
        dados.get("identificador", "")
    ).strip()

    senha = str(
        dados.get("senha", "")
    )

    tipo = str(
        dados.get("tipo", "")
    ).strip()

    if not identificador or not senha:
        return _error(
            "Informe o usuário e a senha."
        )

    if tipo not in ("doador", "coletor"):
        return _error(
            "Tipo de usuário inválido."
        )

    identificador_numeros = "".join(
        c for c in identificador
        if c.isdigit()
    )

    conexao = conectar()

    try:

        usuario = conexao.execute("""
            SELECT *
            FROM usuarios
            WHERE tipo = %s
            AND (
                lower(email) = lower(%s)
                OR telefone = %s
                OR cpf = %s
            )
            LIMIT 1
        """, (
            tipo,
            identificador,
            identificador,
            identificador
        )).fetchone()

        # Caso telefone ou CPF estejam formatados,
        # fazemos uma segunda busca somente por números.
        if usuario is None and identificador_numeros:

            usuarios = conexao.execute("""
                SELECT *
                FROM usuarios
                WHERE tipo = %s
            """, (tipo,)).fetchall()

            for candidato in usuarios:

                telefone = "".join(
                    c for c in (candidato["telefone"] or "")
                    if c.isdigit()
                )

                cpf = "".join(
                    c for c in (candidato["cpf"] or "")
                    if c.isdigit()
                )

                if (
                    identificador_numeros == telefone
                    or identificador_numeros == cpf
                ):
                    usuario = candidato
                    break

        if usuario is None:

            return _error(
                "E-mail, telefone, CPF ou senha incorretos.",
                401
            )

        senha_correta = check_password_hash(
            usuario["senha_hash"],
            senha
        )

        if not senha_correta:

            return _error(
                "E-mail, telefone, CPF ou senha incorretos.",
                401
            )

        session["usuario_id"] = usuario["id"]
        session["tipo"] = usuario["tipo"]
        session["nome"] = usuario["nome"]

        return jsonify({
            "ok": True,
            "usuario": {
                "id": usuario["id"],
                "nome": usuario["nome"],
                "tipo": usuario["tipo"],
                "email": usuario["email"],
                "telefone": usuario["telefone"],
                "cpf": usuario["cpf"],
                "endereco": usuario["endereco"],
                "estadoCivil": usuario["estado_civil"]
            }
        })
    finally:
        conexao.close()


def serializar_doacao(row):
    return {
        "id": row["id"],
        "ownerId": row["doador_id"],
        "ownerName": row["doador_nome"],
        "name": row["nome_material"],
        "type": row["tipo_material"],
        "quantity": row["quantidade"] or "",
        "address": row["endereco"],
        "city": row["cidade"],
        "cep": row["cep"],
        "clean": row["limpo"],
        "position": [row["latitude"], row["longitude"]],
        "status": row["status"],
        "collectorId": row["coletor_id"],
        "collectorName": row.get("coletor_nome"),
        "createdAt": row["criada_em"].isoformat() if row["criada_em"] else None,
        "acceptedAt": row["aceita_em"].isoformat() if row["aceita_em"] else None,
    }


def carregar_doacao(conexao, doacao_id):
    return conexao.execute("""
        SELECT d.*, u.nome AS doador_nome, c.nome AS coletor_nome
        FROM doacoes d
        JOIN usuarios u ON u.id = d.doador_id
        LEFT JOIN usuarios c ON c.id = d.coletor_id
        WHERE d.id = %s
    """, (doacao_id,)).fetchone()


@app.get("/api/doacoes")
def listar_doacoes():
    usuario_id = session.get("usuario_id")
    usuario_tipo = session.get("tipo")
    if not usuario_id or usuario_tipo not in ("doador", "coletor"):
        return _error("Faça login para consultar os materiais.", 401)

    with conectar() as conexao:
        rows = conexao.execute("""
            SELECT d.*, u.nome AS doador_nome, c.nome AS coletor_nome
            FROM doacoes d
            JOIN usuarios u ON u.id = d.doador_id
            LEFT JOIN usuarios c ON c.id = d.coletor_id
            WHERE d.status = 'disponivel'
               OR d.doador_id = %s
               OR d.coletor_id = %s
            ORDER BY d.criada_em DESC
        """, (usuario_id, usuario_id)).fetchall()
    return jsonify({"doacoes": [serializar_doacao(row) for row in rows]})


@app.post("/api/geocodificar")
def geocodificar_endereco():
    global _last_geocode_request
    if not session.get("usuario_id") or session.get("tipo") != "doador":
        return _error("Entre com uma conta de doador para localizar o material.", 403)

    dados = request.get_json(silent=True) or {}
    endereco = str(dados.get("address", "")).strip()
    cidade = str(dados.get("city", "")).strip()
    cep = "".join(c for c in str(dados.get("cep", "")) if c.isdigit())
    if not endereco or not cidade or len(cep) != 8:
        return _error("Informe o endereço, a cidade e um CEP válido.")

    queries = [
        f"{endereco}, {cidade}, {cep}, SP, Brasil",
        f"{endereco}, {cidade}, Sao Paulo, Brasil"
    ]
    cache_key = queries[0].casefold()
    if cache_key in _geocode_cache:
        return jsonify({"position": _geocode_cache[cache_key]})

    places = []
    for query in queries:
        # A instância pública do Nominatim limita o uso a uma solicitação por segundo.
        delay = 1.05 - (time.monotonic() - _last_geocode_request)
        if delay > 0:
            time.sleep(delay)
        params = urlencode({
            "format": "jsonv2", "addressdetails": 1, "limit": 1,
            "bounded": 1, "viewbox": "-53.15,-19.70,-44.00,-25.35", "q": query
        })
        req = Request(
            "https://nominatim.openstreetmap.org/search?" + params,
            headers={"User-Agent": "EcoMap/1.0", "Accept": "application/json"}
        )
        try:
            with urlopen(req, timeout=12) as response:
                places = json.loads(response.read().decode("utf-8"))
        except Exception:
            app.logger.exception("Falha ao consultar Nominatim")
            return _error("O serviço de endereços está temporariamente indisponível. Tente novamente.", 502)
        finally:
            _last_geocode_request = time.monotonic()
        if places:
            break

    if not places:
        return _error("Endereço não encontrado. Confira a rua, o número e o CEP.", 404)

    place = places[0]
    position = [float(place["lat"]), float(place["lon"])]
    address_details = place.get("address", {})
    state = (address_details.get("state") or "").casefold()
    country = (address_details.get("country_code") or "").casefold()
    if not (-25.31222 <= position[0] <= -19.77972 and -53.11 <= position[1] <= -44.16139):
        return _error("Esse endereço fica fora da área atendida em São Paulo.")
    if "sao paulo" not in state and "são paulo" not in state:
        return _error("Confirme um endereço dentro do estado de São Paulo.")
    if country and country != "br":
        return _error("Confirme um endereço dentro do Brasil.")

    _geocode_cache[cache_key] = position
    return jsonify({"position": position})


@app.post("/api/doacoes")
def criar_doacao():
    usuario_id = session.get("usuario_id")
    if not usuario_id or session.get("tipo") != "doador":
        return _error("Entre com uma conta de doador para publicar materiais.", 403)

    dados = request.get_json(silent=True) or {}
    nome = str(dados.get("name", "")).strip()
    tipo = str(dados.get("type", "")).strip().lower()
    quantidade = str(dados.get("quantity", "")).strip()
    endereco = str(dados.get("address", "")).strip()
    cidade = str(dados.get("city", "")).strip()
    cep = str(dados.get("cep", "")).strip()
    try:
        latitude, longitude = (float(value) for value in dados.get("position", []))
    except (TypeError, ValueError):
        return _error("Não foi possível localizar o endereço no mapa.")

    tipos_validos = {"plastico", "papel", "metal", "vidro", "eletronico", "textil"}
    if not all((nome, endereco, cidade, cep)) or tipo not in tipos_validos:
        return _error("Preencha os dados obrigatórios do material.")
    if not (-25.31222 <= latitude <= -19.77972 and -53.11 <= longitude <= -44.16139):
        return _error("O endereço precisa estar dentro da área atendida em São Paulo.")

    with conectar() as conexao:
        result = conexao.execute("""
            INSERT INTO doacoes (
                doador_id, nome_material, tipo_material, quantidade,
                endereco, cidade, cep, limpo, latitude, longitude
            ) VALUES (%s, %s, %s, %s, %s, %s, %s, %s, %s, %s)
            RETURNING id
        """, (
            usuario_id, nome, tipo, quantidade, endereco, cidade, cep,
            bool(dados.get("clean")), latitude, longitude
        ))
        doacao = carregar_doacao(conexao, result.fetchone()["id"])
    return jsonify({"doacao": serializar_doacao(doacao)}), 201


@app.post("/api/doacoes/<int:doacao_id>/aceitar")
def aceitar_doacao(doacao_id):
    usuario_id = session.get("usuario_id")
    if not usuario_id or session.get("tipo") != "coletor":
        return _error("Entre com uma conta de coletor para aceitar uma coleta.", 403)

    with conectar() as conexao:
        result = conexao.execute("""
            UPDATE doacoes
            SET status = 'aceita', coletor_id = %s, aceita_em = CURRENT_TIMESTAMP
            WHERE id = %s AND status = 'disponivel'
            RETURNING id
        """, (usuario_id, doacao_id))
        accepted = result.fetchone()
        if not accepted:
            existing = conexao.execute(
                "SELECT status, coletor_id FROM doacoes WHERE id = %s",
                (doacao_id,)
            ).fetchone()
            if not existing:
                return _error("Material não encontrado.", 404)
            if existing["status"] != "aceita" or existing["coletor_id"] != usuario_id:
                return _error("Esta coleta já foi aceita por outra pessoa.", 409)
            accepted_id = doacao_id
        else:
            accepted_id = accepted["id"]
        doacao = carregar_doacao(conexao, accepted_id)
    return jsonify({"doacao": serializar_doacao(doacao)})


@app.get("/api/me")
def usuario_atual():
    usuario_id = session.get("usuario_id")
    if not usuario_id:
        return _error("Faça login novamente.", 401)
    with conectar() as conexao:
        usuario = conexao.execute("""
            SELECT id, nome, email, telefone, cpf, endereco, estado_civil, tipo
            FROM usuarios WHERE id = %s
        """, (usuario_id,)).fetchone()
    if not usuario:
        session.clear()
        return _error("Conta não encontrada.", 404)
    return jsonify({"usuario": {
        "id": usuario["id"], "nome": usuario["nome"], "email": usuario["email"],
        "telefone": usuario["telefone"], "cpf": usuario["cpf"],
        "endereco": usuario["endereco"], "estadoCivil": usuario["estado_civil"],
        "tipo": usuario["tipo"]
    }})




@app.post("/api/logout")
def logout():
    session.clear()

    return jsonify({
        "ok": True,
        "mensagem": "Logout realizado com sucesso."
    })
# ---------------------------------------------------------y
# PÁGINA INICIAL
# ---------------------------------------------------------

@app.get("/")
def home():

    return send_from_directory(
        PROJECT_ROOT,
        "index.html"
    )



@app.get("/<path:filename>")
def frontend_file(filename: str):

    requested = (
        PROJECT_ROOT / filename
    ).resolve()

    if not str(requested).startswith(
        str(PROJECT_ROOT)
    ):

        return _error(
            "Arquivo não encontrado.",
            404
        )

    if requested.name.startswith("."):

        return _error(
            "Arquivo não encontrado.",
            404
        )

    if requested.suffix.lower() in {
        ".py",
        ".env",
        ".pyc"
    }:

        return _error(
            "Arquivo não encontrado.",
            404
        )

    if not requested.is_file():

        return _error(
            "Arquivo não encontrado.",
            404
        )

    return send_from_directory(
        PROJECT_ROOT,
        filename
    )

if __name__ == "__main__":

    app.run(
        host="0.0.0.0",
        port=int(
            os.getenv(
                "PORT",
                "5000"
            )
        ),
        debug=False
    )
