FROM node:24-bookworm-slim AS build
WORKDIR /src
RUN npm install -g pnpm@11.25.0
COPY . .
RUN pnpm install --frozen-lockfile && pnpm build
FROM node:24-bookworm-slim
WORKDIR /app
RUN mkdir /data && chown node:node /data
COPY --from=build /src/apps/server/dist/index.cjs .
COPY --from=build /src/apps/server/dist/THIRD_PARTY.txt /src/LICENSE ./
USER node
ENV HOST=0.0.0.0 PORT=7331
EXPOSE 7331
HEALTHCHECK --interval=15s --timeout=4s --start-period=5s CMD node -e "fetch('http://127.0.0.1:'+process.env.PORT+'/health').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"
CMD ["node","index.cjs"]
