/**
 * Runs before the browser tests, which use the dev server rather than start their own.
 */
export default async function checkServer(): Promise<void> {
  const isRunning = await fetch("http://localhost:8080/fr").then(
    (response) => response.ok,
    () => false
  );
  if (!isRunning) {
    throw new Error("The site isn't running on http://localhost:8080. Start it with: npm run dev");
  }
}
