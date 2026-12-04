# /// script
# requires-python = ">=3.10"
# dependencies = []
# ///
"""
Google Events (SerpAPI) x Ticketeiras
=====================================

Busca eventos no Google Events via SerpAPI e identifica em quais ticketeiras
(Disk Ingressos, Sympla, Ingresse, Eventim, Ticketmaster...) cada evento é vendido,
a partir do campo `ticket_info` da resposta.

Uso:
    uv run tools/google_events_ticketeiras.py --termos "shows" "teatro" --cidades "São Paulo" "Curitiba"
    uv run tools/google_events_ticketeiras.py --query "eventos em Porto Alegre" --paginas 3 --periodo week

A chave é lida de SERPAPI_KEY (variável de ambiente ou arquivo .env na pasta atual ou ao lado do script).

Saídas (pasta --saida, padrão ./saida):
    eventos.csv              1 linha por evento (deduplicado), com a lista de ticketeiras
    eventos_ticketeiras.csv  1 linha por (evento, ticketeira) com o link de compra
    resumo_ticketeiras.csv   contagem de eventos por ticketeira (e exclusivos)
    eventos.json             eventos normalizados completos
"""

from __future__ import annotations

import argparse
import csv
import hashlib
import json
import os
import re
import sys
import time
import unicodedata
import urllib.error
import urllib.parse
import urllib.request
from collections import Counter
from pathlib import Path

SERPAPI_URL = "https://serpapi.com/search.json"
BASE_DIR = Path(__file__).resolve().parent

# domínio -> nome da ticketeira. A comparação é por sufixo do host, então
# "www.sympla.com.br" e "bileto.sympla.com.br" casam com "sympla.com.br".
TICKETEIRAS: dict[str, str] = {
    "diskingressos.com.br": "Disk Ingressos",
    "sympla.com.br": "Sympla",
    "ingresse.com": "Ingresse",
    "eventim.com.br": "Eventim",
    "ticketmaster.com.br": "Ticketmaster",
    "ticketmaster.com": "Ticketmaster",
    "ingressorapido.com.br": "Ingresso Rápido",
    "bilheteriadigital.com": "Bilheteria Digital",
    "ticket360.com.br": "Ticket360",
    "uhuu.com": "Uhuu",
    "blueticket.com.br": "Blueticket",
    "totalacesso.com": "Total Acesso",
    "guicheweb.com.br": "Guichê Web",
    "clubedoingresso.com": "Clube do Ingresso",
    "eventbrite.com.br": "Eventbrite",
    "eventbrite.com": "Eventbrite",
    "shotgun.live": "Shotgun",
    "outgo.com.br": "Outgo",
    "q2ingressos.com.br": "Q2 Ingressos",
    "compreingressos.com": "Compre Ingressos",
    "megabilheteria.com": "Mega Bilheteria",
    "minhaentrada.com.br": "Minha Entrada",
    "ingressonacional.com.br": "Ingresso Nacional",
    "ingressodigital.com": "Ingresso Digital",
    "pensanoevento.com.br": "Pensa no Evento",
    "zig.tickets": "Zig Tickets",
    "articket.com.br": "Articket",
    "tudus.com.br": "Tudus",
    "furafila.com.br": "Fura Fila",
    "ticketsports.com.br": "Ticket Sports",
    "ingressocerto.com": "Ingresso Certo",
    "baladapp.com.br": "BaladAPP",
    "byinti.com": "Inti",
    "bilheteriaexpress.com.br": "Bilheteria Express",
    "eticket.center": "eTicket Center",
    "livepass.com.br": "Livepass",
    "tickets4fun.com.br": "Tickets For Fun",
    "allaccess.com.br": "All Access",
    "fastix.com.br": "Fastix",
    "viagogo.com": "Viagogo (revenda)",
    "viagogo.com.br": "Viagogo (revenda)",
    "stubhub.com": "StubHub (revenda)",
}

# Fontes que aparecem em ticket_info mas não são ticketeiras (agregadores/infos).
NAO_TICKETEIRAS = {
    "allevents.in", "facebook.com", "instagram.com", "songkick.com", "bandsintown.com",
    "jambase.com", "eventfinda.com", "10times.com", "evvnt.com", "guiadasemana.com.br",
    "spcity.com.br", "timeout.com", "google.com",
}


# --------------------------------------------------------------------------- util

def carregar_env(caminho: Path) -> None:
    """Lê KEY=VALUE de um .env sem sobrescrever variáveis já definidas."""
    if not caminho.is_file():
        return
    for linha in caminho.read_text(encoding="utf-8").splitlines():
        linha = linha.strip()
        if not linha or linha.startswith("#") or "=" not in linha:
            continue
        k, v = linha.split("=", 1)
        os.environ.setdefault(k.strip(), v.strip().strip('"').strip("'"))


def slug(texto: str) -> str:
    """Normaliza texto para comparação: sem acentos, minúsculo, só letras/números e espaços."""
    texto = unicodedata.normalize("NFKD", texto or "").encode("ascii", "ignore").decode()
    return re.sub(r"[^a-z0-9]+", " ", texto.lower()).strip()


def host_de(url: str) -> str:
    """Retorna o host da URL em minúsculas, sem o prefixo "www." ("" se inválida)."""
    try:
        host = urllib.parse.urlparse(url).hostname or ""
    except ValueError:
        return ""
    return host.lower().removeprefix("www.")


def identificar_ticketeira(link: str, source: str) -> tuple[str, bool]:
    """Retorna (nome, é_ticketeira_conhecida)."""
    host = host_de(link)
    for dominio, nome in TICKETEIRAS.items():
        if host == dominio or host.endswith("." + dominio):
            return nome, True
    # fallback pelo nome da fonte que o Google exibe ("Sympla", "Eventim"...)
    s = slug(source)
    for nome in set(TICKETEIRAS.values()):
        if s and s == slug(nome):
            return nome, True
    return (source or host or "desconhecida"), False


# ---------------------------------------------------------------------- SerpAPI

def chamar_serpapi(
    params: dict, api_key: str, cache_dir: Path | None, tentativas: int = 3
) -> dict:
    """GET na SerpAPI com cache local em disco (para não gastar créditos repetidos)."""
    chave_cache = hashlib.sha1(json.dumps(params, sort_keys=True).encode()).hexdigest()
    if cache_dir:
        arq = cache_dir / f"{chave_cache}.json"
        if arq.is_file():
            return json.loads(arq.read_text(encoding="utf-8"))

    url = SERPAPI_URL + "?" + urllib.parse.urlencode({**params, "api_key": api_key})
    ultimo_erro: Exception | None = None
    for i in range(tentativas):
        try:
            with urllib.request.urlopen(url, timeout=60) as resp:
                dados = json.loads(resp.read().decode("utf-8"))
            break
        except urllib.error.HTTPError as e:
            corpo = e.read().decode("utf-8", "ignore")
            try:
                msg = json.loads(corpo).get("error", corpo)
            except json.JSONDecodeError:
                msg = corpo
            if e.code in (401, 403):
                raise SystemExit(f"SerpAPI recusou a chave ({e.code}): {msg}") from e
            if e.code == 429 or e.code >= 500:
                ultimo_erro = RuntimeError(f"HTTP {e.code}: {msg}")
                time.sleep(2 ** i)
                continue
            # 400 com "hasn't returned any results" é só busca vazia
            return {"error": msg}
        except (urllib.error.URLError, TimeoutError) as e:
            ultimo_erro = e
            time.sleep(2 ** i)
    else:
        raise RuntimeError(f"Falha ao consultar SerpAPI: {ultimo_erro}")

    if cache_dir and "error" not in dados:
        cache_dir.mkdir(parents=True, exist_ok=True)
        (cache_dir / f"{chave_cache}.json").write_text(
            json.dumps(dados, ensure_ascii=False), encoding="utf-8"
        )
    return dados


def buscar_eventos(  # pylint: disable=too-many-arguments
    q: str, api_key: str, *, paginas: int, periodo: str | None, location: str | None,
    hl: str, gl: str, cache_dir: Path | None, pausa: float,
) -> list[dict]:
    """Busca até `paginas` páginas de eventos do Google Events para a query `q`."""
    resultados: list[dict] = []
    for pagina in range(paginas):
        params = {"engine": "google_events", "q": q, "hl": hl, "gl": gl, "start": pagina * 10}
        if periodo:
            params["htichips"] = periodo
        if location:
            params["location"] = location
        dados = chamar_serpapi(params, api_key, cache_dir)
        if "error" in dados:
            if pagina == 0:
                print(f"  ! '{q}': {dados['error']}", file=sys.stderr)
            break
        eventos = dados.get("events_results") or []
        for ev in eventos:
            ev["_query"] = q
        resultados.extend(eventos)
        print(f"  '{q}' página {pagina + 1}: {len(eventos)} eventos", file=sys.stderr)
        if len(eventos) < 10 or "serpapi_pagination" not in dados:
            break
        time.sleep(pausa)
    return resultados


# ------------------------------------------------------------------ normalização

def normalizar(ev: dict) -> dict:
    """Converte um evento bruto da SerpAPI no formato interno, com as ticketeiras identificadas."""
    data = ev.get("date") or {}
    venue = ev.get("venue") or {}
    endereco = ev.get("address") or []
    ingressos = []
    vistos = set()
    for t in ev.get("ticket_info") or []:
        link = t.get("link", "")
        nome, conhecida = identificar_ticketeira(link, t.get("source", ""))
        if (nome, link) in vistos:
            continue
        vistos.add((nome, link))
        ingressos.append({
            "ticketeira": nome,
            "conhecida": conhecida,
            "fonte_google": t.get("source", ""),
            "tipo_link": t.get("link_type", ""),
            "link": link,
        })
    return {
        "titulo": ev.get("title", ""),
        "data_inicio": data.get("start_date", ""),
        "quando": data.get("when", ""),
        "local": venue.get("name") or (endereco[0] if endereco else ""),
        "endereco": " | ".join(endereco),
        "link_google": ev.get("link", ""),
        "descricao": ev.get("description", ""),
        "thumbnail": ev.get("thumbnail", ""),
        "queries": [ev["_query"]] if ev.get("_query") else [],
        "ingressos": ingressos,
    }


def chave_evento(e: dict) -> str:
    """Chave de deduplicação: título + data de início + local, normalizados."""
    return "|".join([slug(e["titulo"]), slug(e["data_inicio"]), slug(e["local"])])


def deduplicar(eventos: list[dict]) -> list[dict]:
    """Junta eventos repetidos entre queries, unindo queries e links de ingresso."""
    por_chave: dict[str, dict] = {}
    for e in eventos:
        k = chave_evento(e)
        if k not in por_chave:
            por_chave[k] = e
            continue
        base = por_chave[k]
        base["queries"] = sorted(set(base["queries"]) | set(e["queries"]))
        links = {(i["ticketeira"], i["link"]) for i in base["ingressos"]}
        base["ingressos"] += [
            i for i in e["ingressos"] if (i["ticketeira"], i["link"]) not in links
        ]
    return list(por_chave.values())


def ticketeiras_do_evento(e: dict, somente_conhecidas: bool) -> list[str]:
    """Lista ordenada das ticketeiras do evento (só as conhecidas, se pedido)."""
    return sorted(
        {i["ticketeira"] for i in e["ingressos"] if i["conhecida"] or not somente_conhecidas}
    )


def _pct(parte: int, total: int) -> str:
    """Percentual com uma casa decimal e vírgula (formato brasileiro)."""
    return f"{100 * parte / max(total, 1):.1f}".replace(".", ",")


# ------------------------------------------------------------------------ saída

def salvar(eventos: list[dict], saida: Path, somente_conhecidas: bool) -> Counter:
    """Grava eventos.json e os três CSVs; retorna a contagem de eventos por ticketeira."""
    saida.mkdir(parents=True, exist_ok=True)
    (saida / "eventos.json").write_text(
        json.dumps(eventos, ensure_ascii=False, indent=2), encoding="utf-8"
    )

    with open(saida / "eventos.csv", "w", newline="", encoding="utf-8-sig") as f:
        w = csv.writer(f, delimiter=";")
        w.writerow(["titulo", "data_inicio", "quando", "local", "endereco",
                    "qtd_ticketeiras", "ticketeiras", "queries", "link_google"])
        for e in eventos:
            tks = ticketeiras_do_evento(e, somente_conhecidas)
            w.writerow([e["titulo"], e["data_inicio"], e["quando"], e["local"], e["endereco"],
                        len(tks), ", ".join(tks), " / ".join(e["queries"]), e["link_google"]])

    with open(saida / "eventos_ticketeiras.csv", "w", newline="", encoding="utf-8-sig") as f:
        w = csv.writer(f, delimiter=";")
        w.writerow(["titulo", "data_inicio", "local", "ticketeira", "conhecida",
                    "fonte_google", "tipo_link", "link"])
        for e in eventos:
            for i in e["ingressos"]:
                if somente_conhecidas and not i["conhecida"]:
                    continue
                w.writerow([
                    e["titulo"], e["data_inicio"], e["local"], i["ticketeira"],
                    "sim" if i["conhecida"] else "não",
                    i["fonte_google"], i["tipo_link"], i["link"],
                ])

    total, exclusivos = Counter(), Counter()
    for e in eventos:
        tks = ticketeiras_do_evento(e, somente_conhecidas)
        total.update(tks)
        if len(tks) == 1:
            exclusivos[tks[0]] += 1
    sem_ticketeira = sum(1 for e in eventos if not ticketeiras_do_evento(e, True))

    with open(saida / "resumo_ticketeiras.csv", "w", newline="", encoding="utf-8-sig") as f:
        w = csv.writer(f, delimiter=";")
        w.writerow(["ticketeira", "eventos", "pct_eventos", "exclusivos"])
        for nome, n in total.most_common():
            w.writerow([nome, n, _pct(n, len(eventos)), exclusivos[nome]])
        w.writerow(["(sem ticketeira conhecida)", sem_ticketeira,
                    _pct(sem_ticketeira, len(eventos)), ""])
    return total


# ------------------------------------------------------------------------- main

def montar_queries(args) -> list[str]:
    """Monta a lista de queries (sem repetição) a partir de --query, --termos e --cidades."""
    qs = list(args.query or [])
    if args.termos and args.cidades:
        qs += [f"{t} em {c}" for t in args.termos for c in args.cidades]
    elif args.termos:
        qs += args.termos
    elif args.cidades:
        qs += [f"eventos em {c}" for c in args.cidades]
    return list(dict.fromkeys(qs))


def main() -> None:  # pylint: disable=too-many-locals,too-many-statements
    """Ponto de entrada: lê os argumentos, busca/processa os eventos e grava as saídas."""
    p = argparse.ArgumentParser(description="Google Events (SerpAPI) x ticketeiras")
    p.add_argument("--query", "-q", nargs="+",
                   help="queries completas, ex: 'shows em Curitiba'")
    p.add_argument("--termos", nargs="+",
                   help="termos combinados com --cidades, ex: shows teatro festas")
    p.add_argument("--cidades", nargs="+", help="cidades, ex: 'São Paulo' Curitiba")
    p.add_argument("--paginas", type=int, default=2,
                   help="páginas por query (10 eventos/página; 1 crédito cada)")
    p.add_argument("--periodo",
                   help="htichips: today, tomorrow, week, weekend, next_week, month, next_month "
                        "(ou valor cru, ex: 'date:week,event_type:Virtual-Event')")
    p.add_argument("--location",
                   help="parâmetro location da SerpAPI, "
                        "ex: 'Sao Paulo, State of Sao Paulo, Brazil'")
    p.add_argument("--hl", default="pt-br")
    p.add_argument("--gl", default="br")
    p.add_argument("--saida", default="saida", help="pasta de saída")
    p.add_argument("--todas-fontes", action="store_true",
                   help="incluir no resumo fontes não reconhecidas como ticketeira")
    p.add_argument("--sem-cache", action="store_true", help="não usar/gravar cache local")
    p.add_argument("--pausa", type=float, default=0.5, help="segundos entre páginas")
    p.add_argument("--offline", metavar="JSON",
                   help="processar um JSON salvo da SerpAPI em vez de chamar a API")
    args = p.parse_args()

    periodo = args.periodo
    if periodo and ":" not in periodo:
        periodo = f"date:{periodo}"

    if args.offline:
        dados = json.loads(Path(args.offline).read_text(encoding="utf-8"))
        if isinstance(dados, dict):
            brutos = dados.get("events_results", [])
            query_offline = dados.get("search_parameters", {}).get("q", "offline")
        else:
            brutos, query_offline = dados, "offline"
        for ev in brutos:
            ev.setdefault("_query", query_offline)
    else:
        carregar_env(BASE_DIR / ".env")
        carregar_env(Path.cwd() / ".env")
        api_key = os.environ.get("SERPAPI_KEY") or os.environ.get("SERPAPI_API_KEY")
        if not api_key:
            raise SystemExit(
                "Defina SERPAPI_KEY no ambiente ou num arquivo .env (veja .env.example)."
            )
        queries = montar_queries(args)
        if not queries:
            p.error("informe --query, --termos e/ou --cidades")
        cache_dir = None if args.sem_cache else BASE_DIR / ".cache_serpapi"
        print(f"{len(queries)} queries x até {args.paginas} páginas "
              f"(máx. {len(queries) * args.paginas} créditos, cache reaproveita)", file=sys.stderr)
        brutos = []
        for q in queries:
            brutos += buscar_eventos(q, api_key, paginas=args.paginas, periodo=periodo,
                                     location=args.location, hl=args.hl, gl=args.gl,
                                     cache_dir=cache_dir, pausa=args.pausa)

    eventos = deduplicar([normalizar(e) for e in brutos])
    eventos.sort(key=lambda e: (e["data_inicio"], e["titulo"]))
    saida = Path(args.saida)
    total = salvar(eventos, saida, somente_conhecidas=not args.todas_fontes)

    print(f"\n{len(brutos)} resultados -> {len(eventos)} eventos únicos", file=sys.stderr)
    print("Eventos por ticketeira:", file=sys.stderr)
    for nome, n in total.most_common(15):
        print(f"  {nome:<24} {n:>4}  ({100 * n / max(len(eventos), 1):.0f}%)", file=sys.stderr)
    nao_mapeadas = Counter(
        host_de(i["link"]) for e in eventos for i in e["ingressos"] if not i["conhecida"]
    )
    nao_mapeadas = {h: n for h, n in nao_mapeadas.items() if h and h not in NAO_TICKETEIRAS
                    and not any(h.endswith("." + x) for x in NAO_TICKETEIRAS)}
    if nao_mapeadas:
        print("\nDomínios não mapeados (avalie incluir em TICKETEIRAS):", file=sys.stderr)
        for h, n in sorted(nao_mapeadas.items(), key=lambda x: -x[1])[:15]:
            print(f"  {h:<34} {n:>4}", file=sys.stderr)
    print(f"\nArquivos em: {saida.resolve()}", file=sys.stderr)


if __name__ == "__main__":
    main()
