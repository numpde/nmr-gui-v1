FROM node:24.4.1-alpine3.22@sha256:820e86612c21d0636580206d802a726f2595366e1b867e564cbc652024151e8a

WORKDIR /app

COPY package.json package-lock.json ./
COPY node_modules ./node_modules

CMD ["npm", "exec", "--", "vite", "--version"]
