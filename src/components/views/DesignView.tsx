import { FormEvent, useState } from 'react';
import { keepPreviousData, useInfiniteQuery } from '@tanstack/react-query';
import { ImageOff, Loader2, Search } from 'lucide-react';
import { type Design, fetchDesigns } from '@/api/designs';
import { LoadFailed } from '@/components/LoadFailed';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';

const DesignCard = ({ design }: { design: Design }) => {
  const [missing, setMissing] = useState(false);
  return (
    <li>
      <a href={design.link} target="_blank" rel="noopener noreferrer" className="group block">
        <div className="flex aspect-[4/3] items-center justify-center overflow-hidden rounded-xl border bg-secondary/40">
          {missing ? (
            <ImageOff className="h-6 w-6 text-muted-foreground" aria-label="The picture is not available" />
          ) : (
            <img
              src={design.image}
              alt=""
              loading="lazy"
              referrerPolicy="no-referrer"
              onError={() => setMissing(true)}
              className="h-full w-full object-cover object-top transition-transform group-hover:scale-[1.02]"
            />
          )}
        </div>
        <p className="mt-2 truncate text-sm font-medium group-hover:underline">{design.title}</p>
        <p className="text-xs text-muted-foreground">{design.source}</p>
      </a>
    </li>
  );
};

/** Designs of others to look at, on computers and phones. */
const DesignView = () => {
  const [text, setText] = useState('');
  const [wanted, setWanted] = useState('');
  const [site, setSite] = useState('');
  const { data, error, isFetching, isFetchingNextPage, isPlaceholderData, hasNextPage, fetchNextPage, refetch } = useInfiniteQuery({
    queryKey: ['designs', wanted, site],
    queryFn: ({ pageParam }) => fetchDesigns(wanted, site, pageParam),
    initialPageParam: 1,
    getNextPageParam: (last, pages) => (last.more ? pages.length + 1 : undefined),
    placeholderData: keepPreviousData,
    staleTime: Infinity,
  });
  const submit = (event: FormEvent) => {
    event.preventDefault();
    setWanted(text.trim());
  };
  const designs = data?.pages.flatMap(({ items }) => items) || [];

  return (
    <div className="mx-auto flex w-full max-w-7xl flex-col gap-4 p-4 md:p-8">
      <form role="search" onSubmit={submit} className="flex gap-2">
        <Input type="search" aria-label="Search designs" placeholder="Search, for example: portfolio" value={text} maxLength={100} onChange={(event) => setText(event.target.value)} />
        <Button type="submit" size="icon" aria-label="Search"><Search className="h-4 w-4" /></Button>
      </form>
      {data && (
        <div className="flex flex-wrap gap-2" role="group" aria-label="Site">
          {['', ...data.pages[0].sites].map((name) => (
            <Button key={name} size="sm" variant={site === name ? 'default' : 'outline'} aria-pressed={site === name} onClick={() => setSite(name)}>
              {name || 'All'}
            </Button>
          ))}
        </div>
      )}
      {!data && !error && <Loader2 className="mx-auto my-16 h-6 w-6 animate-spin text-muted-foreground" aria-label="Loading" />}
      {data && designs.length === 0 && !error && (
        <p className="py-16 text-center text-sm text-muted-foreground">Nothing found{wanted && ` for "${wanted}"`}. Try another word.</p>
      )}
      <ul className={`grid grid-cols-2 gap-4 md:grid-cols-3 xl:grid-cols-4 ${isPlaceholderData ? 'opacity-50' : ''}`}>
        {designs.map((design) => <DesignCard key={design.id} design={design} />)}
      </ul>
      {error && <LoadFailed error={error} busy={isFetching} onRetry={data && !isPlaceholderData ? fetchNextPage : refetch} />}
      {hasNextPage && !error && (
        <Button variant="outline" className="self-center" disabled={isFetchingNextPage} onClick={() => fetchNextPage()}>
          {isFetchingNextPage ? 'Loading...' : 'Show more'}
        </Button>
      )}
    </div>
  );
};

export default DesignView;
