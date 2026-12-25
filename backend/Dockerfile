FROM node:26-alpine

WORKDIR /app

COPY package*.json ./

# npm ci for reproducible installs; omit dev deps for a smaller image.
RUN npm ci --omit=dev

COPY . .

# App reads PORT env (default 5000). Render injects its own PORT.
ENV PORT=5000

EXPOSE 5000

CMD ["npm", "start"]
