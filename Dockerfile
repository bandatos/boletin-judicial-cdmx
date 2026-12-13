# Imagen del server (Node + Pug + SQLite).
#
# La base (~15 GB) y los textos de los boletines (~1.5 GB) NO entran en la
# imagen: se montan en /data como volumen persistente.
#   /data/boletin.sqlite   base armada con build_db.py --indices-server --empresas --personas
#   /data/scraper-data/    <run>/pdfs/boletin_<id>.txt(.gz), para el texto original
#   /data/logs/            registro de accesos por día y reportes de la CSP (lib/registro.js)
# Otras rutas con DB_PATH y SCRAPER_DATA_DIR.

# Scraper y parser en Rust (scraper/boletin_rs): binarios poc (bajar y
# parsear boletines) y precalc (cálculo por aviso), para la corrida diaria.
FROM rust:1.100-slim-bookworm AS rust
WORKDIR /src
COPY scraper/boletin_rs/ ./
RUN cargo build --release --bins

FROM node:24-bookworm-slim AS deps
WORKDIR /app
# Herramientas por si better-sqlite3 no tiene binario precompilado.
RUN apt-get update \
 && apt-get install -y --no-install-recommends python3 make g++ \
 && rm -rf /var/lib/apt/lists/*
COPY server/package.json server/package-lock.json ./
RUN npm ci --omit=dev

FROM node:24-bookworm-slim
# Para la corrida diaria (scraper/diario.py, tarea programada de Coolify):
# Python (orquesta y suma a la base), curl y pdftotext (los usa el scraper
# en Rust para bajar y leer los boletines).
RUN apt-get update \
 && apt-get install -y --no-install-recommends python3 curl poppler-utils ca-certificates \
 && rm -rf /var/lib/apt/lists/*
ENV NODE_ENV=production \
    PORT=3000 \
    HOST=0.0.0.0 \
    DB_PATH=/data/boletin.sqlite \
    SCRAPER_DATA_DIR=/data/scraper-data \
    LOG_DIR=/data/logs
WORKDIR /app
COPY --from=deps /app/node_modules ./node_modules
COPY server/ ./
# Novedades del sitio (/novedades), en la raíz del repo.
COPY CHANGELOG.md ./
COPY scraper/*.py ./scraper/
COPY --from=rust /src/target/release/poc /src/target/release/precalc /src/target/release/boletin ./scraper/boletin_rs/target/release/
# build_db.precalc_version() sella el precálculo con el hash del código Rust.
COPY scraper/boletin_rs/Cargo.lock ./scraper/boletin_rs/
COPY scraper/boletin_rs/src/ ./scraper/boletin_rs/src/
# static-server.js escribe los .min.css/.min.js al lado de los originales.
RUN chown -R node:node /app/static
# Commit del código, para el pie del sitio. Coolify lo pasa como build arg
# si está activo "Include Source Commit in Build".
ARG SOURCE_COMMIT=""
ENV SOURCE_COMMIT=${SOURCE_COMMIT}
USER node
EXPOSE 3000
# Al arrancar se calculan los agregados (~20 s con la base completa).
# Coolify espera el start-period entero antes del primer chequeo: con 10 min
# cada deploy tardaba más de 10 min y se encolaban.
HEALTHCHECK --interval=10s --timeout=5s --start-period=90s --retries=6 \
  CMD node -e "fetch('http://127.0.0.1:'+process.env.PORT+'/health').then(r=>process.exit(r.ok?0:1),()=>process.exit(1))"
CMD ["node", "litigios-cdmx.js"]
