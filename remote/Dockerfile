FROM node:22-bookworm-slim
WORKDIR /app
COPY remote/package.json remote/package-lock.json ./remote/
RUN npm ci --prefix remote --omit=dev
COPY src/fixtures.cjs src/workflow.cjs src/openai.cjs ./src/
COPY remote/auth.mjs remote/a2a.cjs remote/server.cjs ./remote/
USER node
ENV NODE_ENV=production
EXPOSE 3000
CMD ["node", "remote/server.cjs"]
