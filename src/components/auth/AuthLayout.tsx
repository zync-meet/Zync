import type { ReactNode } from 'react';
import { Card, CardContent, CardDescription, CardFooter, CardHeader, CardTitle } from '@/components/ui/card';

interface AuthLayoutProps {
  title: string;
  description: ReactNode;
  children: ReactNode;
  footer?: ReactNode;
}

/** The frame around login, sign-up and password reset. */
export const AuthLayout = ({ title, description, children, footer }: AuthLayoutProps) => (
  <main className="min-h-screen flex items-center justify-center bg-background p-4">
    <div className="w-full max-w-md">
      <div className="flex flex-col items-center mb-6 sm:mb-8">
        <img src="/zync-white.webp" alt="" className="h-16 sm:h-24 w-auto rounded-2xl block dark:hidden" />
        <img src="/zync-dark.webp" alt="" className="h-16 sm:h-24 w-auto rounded-2xl hidden dark:block" />
        <p className="text-2xl sm:text-3xl font-bold tracking-tight mt-3 sm:mt-4">Zync</p>
      </div>
      <Card className="bg-card/50 backdrop-blur-xl border-border shadow-none">
        <CardHeader className="space-y-1">
          <CardTitle as="h1" className="text-xl font-semibold">{title}</CardTitle>
          <CardDescription className="break-words">{description}</CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">{children}</CardContent>
        {footer && <CardFooter className="justify-center text-center text-sm text-muted-foreground">{footer}</CardFooter>}
      </Card>
    </div>
  </main>
);

/** One message under a form, read aloud by screen readers. */
export const AuthMessage = ({ error, info }: { error?: string | null; info?: string | null }) => (
  <div aria-live="polite">
    {error && <p role="alert" className="text-sm text-destructive-foreground rounded-md bg-destructive/60 px-3 py-2">{error}</p>}
    {info && <p className="text-sm rounded-md bg-secondary/40 px-3 py-2">{info}</p>}
  </div>
);
