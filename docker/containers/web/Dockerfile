# check=skip=InvalidDefaultArgInFrom

# Base image args are required; Make/Compose supplies digest-pinned refs.
ARG NODE_IMAGE
ARG NGINX_IMAGE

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
