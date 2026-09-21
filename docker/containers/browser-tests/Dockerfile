# Make/Compose supplies both immutable inputs. The Playwright image contributes
# matching browser binaries and system libraries; the repository dependency
# image contributes the lockfile-selected runner without a second install path.
ARG NPM_DEPS_IMAGE
ARG PLAYWRIGHT_IMAGE
FROM ${NPM_DEPS_IMAGE} AS npm_deps
FROM ${PLAYWRIGHT_IMAGE}

WORKDIR /work

# Playwright supplies browsers and system libraries; the shared dependency
# image supplies Node and npm so browser tests use the build toolchain too.
COPY --from=npm_deps /usr/local/bin/node /usr/bin/node
COPY --from=npm_deps /usr/local/lib/node_modules/npm /usr/lib/node_modules/npm
COPY --from=npm_deps /app/node_modules ./node_modules

USER pwuser
ENTRYPOINT ["node", "--test"]
