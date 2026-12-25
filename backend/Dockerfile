FROM node:26-alpine

WORKDIR /app
ENV NODE_ENV=production

COPY package*.json ./
# Its browser does not run on Alpine. Without one, the Design page shows its saved list.
ENV PUPPETEER_SKIP_DOWNLOAD=true
RUN npm ci --omit=dev && npm cache clean --force

COPY . .

# Render and others give their own PORT.
ENV PORT=5000
EXPOSE 5000

# Pictures wait here until they are at Cloudinary.
RUN mkdir -p uploads && chown node uploads
USER node
# Not through npm, which keeps the stop signal to itself: open notes would not be saved.
CMD ["node", "index.js"]
