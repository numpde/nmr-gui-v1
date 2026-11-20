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

FROM ${PLAYWRIGHT_IMAGE} AS browsers
# The suites use headless Chromium, Firefox and WebKit. Keep browser bytes in
# their own layer so the API runner can share the OS without taking WebKit.
RUN rm -rf /ms-playwright/chromium-[0-9]* /ms-playwright/ffmpeg-* \
    && chmod -R a-w /ms-playwright

FROM ${PLAYWRIGHT_IMAGE} AS browser_os
# Use the donor's native package manager offline to preserve its library ABI.
# Repacking below removes these bytes from the image's layers as well as paths.
RUN --network=none npm uninstall --global --offline --ignore-scripts --no-audit --no-fund yarn \
    && apt-get --no-download --yes --auto-remove purge \
        nodejs git openssh-client curl wget gpg \
    && rm -rf /ms-playwright \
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
COPY --from=browsers /ms-playwright /ms-playwright
WORKDIR /work
COPY --from=npm_deps /app/node_modules ./node_modules

USER pwuser
ENTRYPOINT ["node", "--test"]
