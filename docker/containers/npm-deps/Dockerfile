# check=skip=InvalidDefaultArgInFrom

# Base image args are required; Make/Compose supplies digest-pinned refs.
ARG NODE_IMAGE
FROM ${NODE_IMAGE}

WORKDIR /app

COPY package.json package-lock.json ./
COPY node_modules ./node_modules

CMD ["npm", "exec", "--", "vite", "--version"]
