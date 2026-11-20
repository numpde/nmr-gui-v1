# Base image args are required; Make/Compose supplies digest-pinned refs.
ARG NODE_IMAGE
ARG NPM_DEPS_IMAGE
ARG NGINX_IMAGE

FROM ${NPM_DEPS_IMAGE} AS npm_deps
FROM ${NODE_IMAGE} AS build

WORKDIR /app

COPY app/package.json ./
COPY --from=npm_deps /app/node_modules ./node_modules
COPY app/*.html app/tsconfig.json app/vite.config.ts ./
COPY app/src ./src
RUN npm run build
# nginx serves these gzip files directly or decompresses them for identity clients.
# Keep fonts and small files in their original representation.
RUN find dist/assets -type f \
      \( -name '*.js' -o -name '*.css' -o -name '*.json' -o -name '*.svg' \) \
      -size +1023c -exec gzip -n -9 -- {} +

FROM ${NGINX_IMAGE} AS runtime
USER root
# The GUI loads no dynamic modules, and its shell/sed entrypoint needs neither
# curl nor envsubst. Let apk preserve only the remaining dependency closure.
RUN apk del --no-network \
      nginx-module-geoip nginx-module-image-filter nginx-module-njs nginx-module-xslt \
      curl gettext-envsubst
# The runtime starts the regular binary; omit the separate vendor debug build.
# Keep APK's package records and licenses as provenance for the retained server.
RUN rm /usr/sbin/nginx-debug

FROM scratch
# Copy the cleaned filesystem so removed packages do not remain in lower layers.
COPY --from=runtime / /
ENV PATH=/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin
USER 101
EXPOSE 8080
STOPSIGNAL SIGQUIT

ARG WEB_ADMITTED_REVISION_LABEL
ARG WEB_ADMITTED_REVISION
ARG WEB_PUBLICATION_LABEL
ARG WEB_PUBLICATION
LABEL ${WEB_ADMITTED_REVISION_LABEL}="${WEB_ADMITTED_REVISION}"
LABEL ${WEB_PUBLICATION_LABEL}="${WEB_PUBLICATION}"
# Reuse the admission receipt so the image label and browser cannot identify
# different revisions.
ENV NMR_GUI_ADMITTED_REVISION="${WEB_ADMITTED_REVISION}"

# Fail the image build unless the bounded runtime health reader is available.
RUN command -v wget >/dev/null && command -v head >/dev/null

COPY docker/containers/web/nginx.conf /runtime/nginx.conf.template
COPY docker/containers/shared/validate-runtime-origin.sh /runtime/validate-runtime-origin.sh
COPY docker/containers/shared/write-runtime-config.sh /runtime/write-runtime-config.sh
COPY docker/containers/shared/check-gui-health.sh /runtime/check-gui-health.sh
COPY docker/containers/web/runtime-config-entrypoint.sh /runtime/runtime-config-entrypoint.sh
COPY --from=build /app/dist /usr/share/nginx/html
COPY --from=build /app/src/assets/fonts/liberation-mono-2.1.5/LICENSE.txt /usr/share/nginx/html/licenses/liberation-mono-2.1.5.txt

ENTRYPOINT ["/runtime/runtime-config-entrypoint.sh"]
CMD ["nginx", "-c", "/tmp/nginx.conf", "-g", "daemon off;"]
