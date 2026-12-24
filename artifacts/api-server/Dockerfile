FROM node:22-slim AS build
WORKDIR /workspace
RUN corepack enable

# Workspace manifests first (cache-friendly) -- everything pnpm needs to
# resolve the graph, nothing that changes on every source edit.
COPY pnpm-workspace.yaml pnpm-lock.yaml package.json .npmrc ./
# pnpm-workspace.yaml's patchedDependencies are hashed at install time.
COPY patches patches
COPY artifacts/api-server/package.json artifacts/api-server/package.json
COPY lib/db/package.json lib/db/package.json
COPY lib/api-zod/package.json lib/api-zod/package.json
COPY lib/api-client-react/package.json lib/api-client-react/package.json
COPY lib/field-controls/package.json lib/field-controls/package.json
COPY lib/spreadsheet-dates/package.json lib/spreadsheet-dates/package.json
COPY scripts/package.json scripts/package.json

RUN pnpm install --frozen-lockfile --filter "@workspace/api-server..."

COPY artifacts/api-server artifacts/api-server
COPY lib/db lib/db
COPY lib/api-zod lib/api-zod
COPY lib/api-client-react lib/api-client-react
COPY lib/field-controls lib/field-controls
COPY lib/spreadsheet-dates lib/spreadsheet-dates

RUN pnpm --filter @workspace/api-server run build

# `pnpm deploy` (not a manual node_modules copy) -- pnpm's per-package
# node_modules are relative symlinks whose targets only resolve correctly
# at their original nesting depth, so copying them into a differently-
# shaped runtime image silently breaks externalized deps (esbuild leaves
# nodemailer, etc. as real requires, not bundled -- see build.mjs's
# `external` list). deploy resolves everything into a flat, relocatable
# node_modules instead.
RUN pnpm --filter @workspace/api-server deploy --prod --legacy /deploy

FROM node:22-slim AS runtime
# src/lib/pptx-to-pdf.ts shells out to `libreoffice --headless` to turn the
# audit PowerPoint report into the PDF attached to audit emails. Impress is
# the only component that needs; Carlito/Liberation are metric-compatible
# with Calibri/Arial so slide text keeps its layout.
RUN apt-get update \
 && apt-get install -y --no-install-recommends \
      libreoffice-impress fonts-crosextra-carlito fonts-liberation fonts-dejavu-core \
 && rm -rf /var/lib/apt/lists/*
# Mirrors the build stage's own path (not /app) -- esbuild-plugin-pino
# bakes pino's worker-thread scripts (dist/thread-stream-worker.mjs etc.)
# in as absolute paths computed at build time from this exact location, so
# the runtime image has to reproduce it or those workers 404 at startup.
WORKDIR /workspace/artifacts/api-server
COPY --from=build --chown=node:node /deploy/node_modules ./node_modules
COPY --from=build --chown=node:node /deploy/package.json ./package.json
COPY --from=build --chown=node:node /workspace/artifacts/api-server/dist ./dist

# node:22-slim ships a built-in non-root "node" user at uid 1000. Using the
# numeric UID (not the name "node") because kubelet's runAsNonRoot check
# can't resolve a username to a UID without starting the container first --
# it only accepts images that already name a numeric, non-zero user.
USER 1000

EXPOSE 8000
ENV PORT=8000
CMD ["node", "--enable-source-maps", "dist/index.mjs"]
