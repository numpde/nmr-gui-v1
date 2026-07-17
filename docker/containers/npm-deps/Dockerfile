# Base image args are required; Make/Compose supplies digest-pinned refs.
ARG NODE_IMAGE
FROM ${NODE_IMAGE}
ARG NPM_DEPS_BUILD_FINGERPRINT_LABEL
ARG NPM_DEPS_BUILD_FINGERPRINT
# Local reuse marker for the dependency image; this is not provenance or integrity.
LABEL ${NPM_DEPS_BUILD_FINGERPRINT_LABEL}=${NPM_DEPS_BUILD_FINGERPRINT}

WORKDIR /app

COPY package.json package-lock.json ./
COPY node_modules ./node_modules

CMD ["npm", "exec", "--", "vite", "--version"]
