# Built from the repository root: the web app imports the proof logs in demo/proof.
FROM node:22-alpine AS build
RUN corepack enable && corepack prepare pnpm@10.28.0 --activate
WORKDIR /repo
COPY web/package.json web/pnpm-lock.yaml web/
RUN cd web && pnpm install --frozen-lockfile
COPY web web
COPY demo/proof demo/proof
RUN cd web && pnpm build

FROM nginx:1.27-alpine
COPY web/nginx.conf /etc/nginx/conf.d/default.conf
COPY web/nginx-headers.inc /etc/nginx/conf.d/headers.inc
COPY --from=build /repo/web/dist /usr/share/nginx/html
EXPOSE 80
