FROM node:24-bookworm-slim
RUN apt-get update && apt-get install -y --no-install-recommends ca-certificates python3 python3-pip python3-venv sqlite3 git build-essential procps && rm -rf /var/lib/apt/lists/*
RUN npm install -g pnpm@10.34.10 && python3 -m venv /opt/tools && /opt/tools/bin/pip install uv
ENV PATH=/opt/tools/bin:$PATH
RUN useradd -u 1001 -m demo && mkdir -p /workspace/app /workspace/data && chown node /workspace/app && chown demo /workspace/data && chmod 700 /workspace/data /home/node
RUN npm install --prefix /opt/agent opencode-linux-$(node -p process.arch)@1.19.6 && ln -s /opt/agent/node_modules/opencode-linux-$(node -p process.arch)/bin/opencode /usr/local/bin/opencode
RUN npm install --prefix /workspace --no-fund --no-audit react@19.2.4 react-dom@19.2.4 express@5.2.1 vite@7.3.1 && chmod 755 /workspace/node_modules/.bin/*
ENV PATH=/workspace/node_modules/.bin:$PATH
COPY static /fixtures/static
WORKDIR /workspace/app
USER node
CMD ["sleep","infinity"]
COPY counter /fixtures/counter
COPY broken /fixtures/broken
COPY voting /fixtures/voting
COPY model /fixtures/model
