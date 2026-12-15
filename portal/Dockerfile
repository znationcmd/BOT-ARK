FROM oven/bun:1.3-alpine
WORKDIR /app
COPY server.ts ./
USER bun
ENV PORT=8080
CMD ["bun", "run", "server.ts"]
