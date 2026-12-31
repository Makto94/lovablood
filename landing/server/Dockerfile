FROM node:22-alpine
WORKDIR /server
COPY package.json site.js node.js ./
COPY api ./api
USER node
CMD ["node", "node.js"]
