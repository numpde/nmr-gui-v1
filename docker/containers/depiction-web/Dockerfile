ARG NPM_DEPS_IMAGE
ARG WEB_IMAGE

FROM ${NPM_DEPS_IMAGE} AS build

COPY app/vite.config.ts ./vite.config.ts
COPY app/tsconfig.json ./tsconfig.json
COPY app/src ./src
COPY app/depiction-fixture ./depiction-fixture

RUN npm exec -- vite build depiction-fixture --config vite.config.ts

FROM ${WEB_IMAGE}

RUN test "$(id -u)" = 101
USER root
RUN find /usr/share/nginx/html -mindepth 1 -delete
USER 101

COPY --from=build /app/depiction-fixture/dist /usr/share/nginx/html
