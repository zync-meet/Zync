import { Link } from "react-router-dom";

const NotFound = () => (
  <main className="flex min-h-screen items-center justify-center bg-background">
    <div className="text-center">
      <h1 className="mb-4 text-4xl font-bold">404</h1>
      <p className="mb-4 text-xl text-muted-foreground">This page does not exist.</p>
      <Link to="/" className="text-foreground underline hover:text-foreground/90">Return to Home</Link>
    </div>
  </main>
);

export default NotFound;
