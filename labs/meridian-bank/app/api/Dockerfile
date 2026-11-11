FROM node:18-alpine
WORKDIR /app
COPY package.json ./
RUN npm install --omit=dev
COPY server.js ./
EXPOSE 8080
# VULN: runs as root; combined with the over-permissioned SA this widens the
# blast radius once a shell is obtained.
CMD ["node","server.js"]
