# Make/Compose supplies both immutable inputs. The Playwright image contributes
# matching browser binaries and system libraries; the repository dependency
# image contributes the lockfile-selected runner without a second install path.
ARG NPM_DEPS_IMAGE
ARG PLAYWRIGHT_IMAGE
FROM ${NPM_DEPS_IMAGE} AS npm_deps
# Select only the browser/capture consumers from the already locked installation.
# Keep optional native binaries (Rollup/esbuild), but omit test-only peer packages.
COPY select-dependencies.mjs /tmp/select-dependencies.mjs
RUN node /tmp/select-dependencies.mjs \
    && npm prune --offline --ignore-scripts --omit=dev --omit=peer --no-audit --no-fund

FROM ${PLAYWRIGHT_IMAGE} AS playwright

FROM ${PLAYWRIGHT_IMAGE} AS browser_os
# Use the donor's native package manager offline to preserve its library ABI.
# Repacking below removes these bytes from the image's layers as well as paths.
RUN --network=none apt-get --no-download --yes --auto-remove purge \
        git openssh-client curl wget gpg \
    && rm -rf /ms-playwright \
        /usr/local/bin/node /usr/local/bin/npm /usr/local/bin/npx \
        /usr/local/bin/yarn /usr/local/bin/yarnpkg \
        /usr/local/lib/node_modules /usr/local/include/node \
    && find /usr -type f -perm /6000 -exec chmod a-s {} +

FROM scratch
COPY --from=browser_os / /
ENV PATH=/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin \
    LANG=C.UTF-8 \
    LC_ALL=C.UTF-8 \
    PLAYWRIGHT_BROWSERS_PATH=/ms-playwright

# Playwright supplies browsers and system libraries; the shared dependency
# image supplies Node so browser tests use the build toolchain too.
COPY --from=npm_deps /usr/local/bin/node /usr/bin/node
COPY --from=npm_deps /usr/local/LICENSE /usr/share/doc/node/LICENSE
# Keep this operation identical to the API runner so both reuse these browsers.
RUN --network=none --mount=type=bind,from=playwright,source=/ms-playwright,target=/browsers,readonly \
    mkdir /ms-playwright \
    && cp -a /browsers/chromium_headless_shell-* /browsers/firefox-* /ms-playwright/ \
    && chmod -R a-w /ms-playwright
# Only WebKit belongs to this additional layer. Touching the shared browsers
# again could copy their files into this layer as well.
RUN --network=none --mount=type=bind,from=playwright,source=/ms-playwright,target=/browsers,readonly \
    cp -a /browsers/webkit-* /ms-playwright/ \
    && chmod -R a-w /ms-playwright/webkit-*
WORKDIR /work
COPY --from=npm_deps /app/node_modules ./node_modules

USER pwuser
# Emit failure details as tests finish, even if a later case reaches the job limit.
ENTRYPOINT ["node", "--test", "--test-reporter=tap"]
