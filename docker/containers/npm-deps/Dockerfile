FROM node:24.4.1-alpine3.22@sha256:820e86612c21d0636580206d802a726f2595366e1b867e564cbc652024151e8a

WORKDIR /app

# Dependency lifecycle scripts are disabled here so dependency materialization
# cannot run arbitrary package hooks in the image build lane.
ENV npm_config_audit=false \
    npm_config_fund=false \
    npm_config_ignore_scripts=true \
    NODE_OPTIONS=--dns-result-order=ipv4first

COPY package.json package-lock.json ./

# TODO(to-review): route npm registry egress through a reviewed allowlist proxy.
# This image build is still a dependency lane, but the proxy checklist item must
# remain unchecked until that boundary exists.
RUN npm ci --ignore-scripts

CMD ["npm", "exec", "--", "vite", "--version"]
