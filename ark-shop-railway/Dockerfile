FROM node:24-alpine
WORKDIR /app
COPY package.json server.mjs worker.mjs cmd-market.mjs ./
ENV PORT=8080 DATA_DIR=/data
EXPOSE 8080
CMD ["node","server.mjs"]
