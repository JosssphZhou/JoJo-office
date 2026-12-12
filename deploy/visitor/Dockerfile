# The visitor office in a container (docs/访客模式.md): a page anyone with the link can walk into, with
# demo employees only. Unlike deploy/container/Dockerfile there is no sshd, no git, no GitHub CLI and
# no agent in the image: the visitor server starts none of them (tests/visitor-isolation.test.ts), so
# it needs nothing but Node and the built office. It answers plain HTTP on $PORT, for a platform's
# router (Fly.io, Railway, Render) or a tunnel to put HTTPS in front of.
#
# Build it from the repository root: docker build -f deploy/visitor/Dockerfile .
FROM node:22-bookworm-slim AS build
WORKDIR /opt/agent-office
COPY package.json package-lock.json ./
# No install scripts: `prepare` would build before the sources are here.
RUN npm ci --ignore-scripts --no-audit --no-fund
# Copy only build inputs. No local settings, worktrees or test evidence enter the image.
COPY tsconfig*.json vite.config.ts ./
COPY scripts/precompress.mjs ./scripts/precompress.mjs
COPY src ./src
COPY bin ./bin
RUN npm run build && npm prune --omit=dev --ignore-scripts --no-audit --no-fund

FROM node:22-bookworm-slim
# Every visitor comes through the platform's router, which says who they are: in X-Forwarded-For
# (--trust-proxy), unless the platform is told apart by a header of its own (fly.toml names Fly.io's).
ENV NODE_ENV=production PORT=8080 AGENT_OFFICE_VISITOR_HOST=0.0.0.0 AGENT_OFFICE_VISITOR_TRUST_PROXY=1
WORKDIR /opt/agent-office
COPY --from=build /opt/agent-office/package.json ./
COPY --from=build /opt/agent-office/bin ./bin
COPY --from=build /opt/agent-office/dist ./dist
COPY --from=build /opt/agent-office/node_modules ./node_modules
# Not root: the office writes only its toys' few files, under the system's temp folder.
USER node
EXPOSE 8080
CMD ["node", "bin/agent-office.js", "visitor"]
