import "dotenv/config"; // First, since env.ts reads the variables as soon as it is imported
import { env } from "./env.js";
import { server } from "./server.js";

server.listen(env.PORT, () => {
  console.info(`Server running at port ${env.PORT}`);
});
