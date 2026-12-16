FROM node:24-bookworm-slim
RUN apt-get update && apt-get install -y --no-install-recommends ca-certificates python3 python3-pip python3-venv sqlite3 git build-essential procps && rm -rf /var/lib/apt/lists/*
RUN npm install -g pnpm@10.34.10 && python3 -m venv /opt/tools && /opt/tools/bin/pip install uv
ENV PATH=/opt/tools/bin:$PATH
RUN useradd -u 1001 -m demo && mkdir -p /workspace/app /workspace/data && chown node /workspace/app && chown demo /workspace/data && chmod 700 /workspace/data /home/node
COPY static /fixtures/static
WORKDIR /workspace/app
USER node
CMD ["sleep","infinity"]
COPY counter /fixtures/counter
COPY broken /fixtures/broken
COPY voting /fixtures/voting
