ARG NODE_IMAGE=docker.io/library/node:24.4.1-alpine3.22@sha256:820e86612c21d0636580206d802a726f2595366e1b867e564cbc652024151e8a
ARG NGINX_IMAGE=docker.io/nginxinc/nginx-unprivileged:1.29-alpine@sha256:0c79d56aee561a1d81c63f00eee5fb5fe29279560cdc55e91425133104c7fbe6

FROM ${NODE_IMAGE} AS build

WORKDIR /app

COPY app/package.json app/package-lock.json ./
COPY --from=nmr-gui/npm-deps:built-from-package-lock /app/node_modules ./node_modules
COPY app/index.html app/tsconfig.json app/vite.config.ts ./
COPY app/src ./src
COPY api-contract /api-contract

RUN npm run build

FROM ${NGINX_IMAGE}

COPY docker/containers/web/nginx.conf /runtime/nginx.conf.template
COPY docker/containers/shared/write-runtime-config.sh /runtime/write-runtime-config.sh
COPY docker/containers/web/runtime-config-entrypoint.sh /runtime/runtime-config-entrypoint.sh
COPY --from=build /app/dist /usr/share/nginx/html

ENTRYPOINT ["/runtime/runtime-config-entrypoint.sh"]
CMD ["nginx", "-c", "/tmp/nginx.conf", "-g", "daemon off;"]
