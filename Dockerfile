FROM node:22-alpine

WORKDIR /app

# Copy dependency manifests
COPY package*.json ./

# Install production dependencies
RUN npm ci --omit=dev || npm install --omit=dev

# Copy application source code
COPY . .

# Create volume mount point for persistent SQLite data
VOLUME ["/app/.ward"]

EXPOSE 4173

ENV PORT=4173
ENV WARD_WALLET_HOST=0.0.0.0
ENV ALLOW_PUBLIC_TESTNET=true

CMD ["npm", "start"]
