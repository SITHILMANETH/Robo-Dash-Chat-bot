module.exports = {
  apps: [
    {
      name: "robodash-chatbot",
      script: "server.mjs",
      env: {
        NODE_ENV: "production",
        PORT: 3001,
      },
    },
  ],
};
