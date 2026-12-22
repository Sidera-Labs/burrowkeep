# Two stages so the runtime image never carries the build toolchain. Vite and
# PostCSS are devDependencies: before this split, `bun install` pulled the whole
# tree and it shipped in /app/node_modules for nothing — and vite's advisories
# (a network-exposed dev-server RCE among them) were in the image whether or not
# anything imported them. The dist it produces is all the runtime needs.
FROM oven/bun:1 AS build

WORKDIR /app

COPY package.json bun.lock* ./
RUN bun install --frozen-lockfile

COPY . .
RUN bun run build

# The runtime image: production dependencies only.
FROM oven/bun:1

WORKDIR /app

COPY package.json bun.lock* ./
RUN bun install --frozen-lockfile --production && bun pm cache rm

COPY --from=build /app/client/dist ./client/dist
COPY . .

RUN mkdir -p /app/var && chown -R bun:bun /app && chmod 0777 /app/var

ENV NODE_ENV=production
ENV BURROW_PORT=7780
ENV BURROW_HOST=0.0.0.0

EXPOSE 7780

VOLUME ["/app/var"]

USER bun

CMD ["sh", "-c", "mkdir -p /app/var && if [ ! -f /app/var/burrow.sqlite ]; then bun run seed; fi && exec bun start"]
