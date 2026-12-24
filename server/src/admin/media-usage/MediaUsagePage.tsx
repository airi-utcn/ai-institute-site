import * as React from 'react';
import {
  Badge,
  Box,
  Button,
  Divider,
  Field,
  Flex,
  Link,
  LinkButton,
  TextInput,
  Typography,
} from '@strapi/design-system';
import { File, Image, Search } from '@strapi/icons';
import { Layouts, Page, useFetchClient } from '@strapi/strapi/admin';
import { useHref } from 'react-router-dom';

import {
  contentManagerPath,
  formatFileSize,
  isImageFile,
  resolveBackendUrl,
  usageLocation,
  type MediaUsageEntry,
  type MediaUsageFile,
} from './media-usage';

interface LookupResponse {
  data: {
    query: string;
    files: MediaUsageFile[];
  };
}

type LookupState =
  | { status: 'idle' }
  | { status: 'loading'; query: string }
  | { status: 'ready'; query: string; files: MediaUsageFile[] }
  | { status: 'error'; query: string; statusCode?: number };

function UsageRow({ usage }: { usage: MediaUsageEntry }) {
  const path = contentManagerPath(usage);
  const href = useHref(path || '/');
  const location = usageLocation(usage);

  return (
    <Flex
      alignItems="center"
      justifyContent="space-between"
      gap={3}
      paddingTop={2}
      paddingBottom={2}
      style={{ borderBottom: '1px solid rgba(0,0,0,0.06)' }}
    >
      <Box minWidth="0" flex="1">
        <Typography fontWeight="semiBold" textColor="neutral800">
          {usage.contentTypeDisplayName}
        </Typography>
        {usage.entryTitle ? (
          <Typography variant="pi" textColor="neutral600" ellipsis>
            {usage.entryTitle}
          </Typography>
        ) : null}
        {location ? (
          <Typography variant="pi" textColor="neutral500" ellipsis>
            {location}
          </Typography>
        ) : null}
      </Box>
      {path ? (
        <LinkButton
          href={href}
          target="_blank"
          rel="noopener noreferrer"
          variant="secondary"
          size="S"
          style={{ flexShrink: 0 }}
        >
          Open
        </LinkButton>
      ) : (
        <Badge variant="warning">Component</Badge>
      )}
    </Flex>
  );
}

function FileResult({ file }: { file: MediaUsageFile }) {
  const backendUrl =
    typeof window !== 'undefined' ? (window as any).strapi?.backendURL : '';
  const fileUrl = resolveBackendUrl(file.url, backendUrl);
  const previewableImage = isImageFile(file) && Boolean(fileUrl);
  const size = formatFileSize(file.size);
  const details = [
    `ID ${file.id}`,
    file.mime || file.ext || null,
    size || null,
    file.width && file.height ? `${file.width} × ${file.height}` : null,
  ].filter(Boolean);

  return (
    <Box background="neutral0" hasRadius shadow="tableShadow" padding={5}>
      <Flex gap={4} alignItems="flex-start" wrap="wrap">
        {previewableImage ? (
          <Box
            hasRadius
            background="neutral100"
            style={{ width: '7rem', height: '7rem', overflow: 'hidden', flexShrink: 0 }}
          >
            <img
              src={fileUrl}
              alt={file.alternativeText || file.name || ''}
              style={{ width: '100%', height: '100%', objectFit: 'contain' }}
            />
          </Box>
        ) : (
          <Flex
            alignItems="center"
            justifyContent="center"
            hasRadius
            background="neutral100"
            style={{ width: '5rem', height: '5rem', flexShrink: 0 }}
          >
            {isImageFile(file) ? <Image width="2rem" height="2rem" /> : <File width="2rem" height="2rem" />}
          </Flex>
        )}

        <Box minWidth="0" flex="1 1 18rem">
          <Typography tag="h2" variant="delta">
            {file.name || `File #${file.id}`}
          </Typography>
          <Flex gap={2} wrap="wrap" marginTop={2} alignItems="center">
            {details.map((detail) => (
              <Badge key={detail} variant="neutral">
                {detail}
              </Badge>
            ))}
          </Flex>
          {file.alternativeText ? (
            <Typography variant="pi" textColor="neutral600" marginTop={2}>
              Alt text: {file.alternativeText}
            </Typography>
          ) : null}
          {fileUrl && file.url ? (
            <Box marginTop={2}>
              <Link href={fileUrl} target="_blank" rel="noopener noreferrer">
                {file.url}
              </Link>
            </Box>
          ) : null}
        </Box>
      </Flex>

      <Divider marginTop={4} marginBottom={4} />

      <Typography tag="h3" variant="sigma" marginBottom={2}>
        Used in ({file.usages.length})
      </Typography>
      {file.usageError ? (
        <Typography variant="pi" textColor="warning700">
          {file.usageError}
        </Typography>
      ) : file.usages.length === 0 ? (
        <Typography variant="pi" textColor="neutral600">
          Not referenced in any content entry.
        </Typography>
      ) : (
        <Box>
          {file.usages.map((usage) => (
            <UsageRow
              key={`${usage.contentTypeUid}::${usage.documentId}::${usage.fieldName || ''}`}
              usage={usage}
            />
          ))}
        </Box>
      )}
    </Box>
  );
}

function LookupResults({ state }: { state: LookupState }) {
  if (state.status === 'idle') {
    return (
      <Box background="neutral0" hasRadius shadow="tableShadow" padding={5}>
        <Typography textColor="neutral600">
          Paste a link to an uploaded file, a file name, or a numeric file ID above to see
          which content entries reference it.
        </Typography>
        <Typography variant="pi" textColor="neutral500" marginTop={2}>
          You can also open any asset in the Media Library and use the <strong>Used in</strong>{' '}
          section in its details dialog.
        </Typography>
      </Box>
    );
  }

  if (state.status === 'loading') {
    return (
      <Box background="neutral0" hasRadius shadow="tableShadow" padding={5}>
        <Typography textColor="neutral600">Looking up media usage…</Typography>
      </Box>
    );
  }

  if (state.status === 'error') {
    return (
      <Box background="neutral0" hasRadius shadow="tableShadow" padding={5}>
        <Typography textColor="danger600">
          {state.statusCode === 403
            ? 'You do not have permission to look up media usage.'
            : 'Could not look up media usage. Try again in a moment.'}
        </Typography>
      </Box>
    );
  }

  if (state.files.length === 0) {
    return (
      <Box background="neutral0" hasRadius shadow="tableShadow" padding={5}>
        <Typography fontWeight="semiBold">No media file matches that link.</Typography>
        <Typography variant="pi" textColor="neutral600" marginTop={2}>
          Check that the link points to an uploaded file (for example a{' '}
          <code>/uploads/…</code> URL), or paste the exact file name from the Media Library.
        </Typography>
      </Box>
    );
  }

  return (
    <Flex direction="column" alignItems="stretch" gap={4}>
      <Typography variant="pi" textColor="neutral600">
        {state.files.length === 1
          ? '1 matching media file'
          : `${state.files.length} matching media files`}
      </Typography>
      {state.files.map((file) => (
        <FileResult key={file.id} file={file} />
      ))}
    </Flex>
  );
}

export default function MediaUsagePage() {
  const { get } = useFetchClient();
  const initialQuery = React.useMemo(() => {
    if (typeof window === 'undefined') return '';
    const params = new URLSearchParams(window.location.search);
    return params.get('q') || params.get('url') || params.get('assetId') || '';
  }, []);
  const [query, setQuery] = React.useState(initialQuery);
  const [state, setState] = React.useState<LookupState>({ status: 'idle' });
  const requestId = React.useRef(0);

  const lookup = React.useCallback(
    (value: string) => {
      const target = value.trim();
      if (!target) return;
      const current = ++requestId.current;
      setState({ status: 'loading', query: target });

      get<LookupResponse>('/media-usage/lookup', { params: { q: target } })
        .then((response) => {
          if (current !== requestId.current) return;
          setState({
            status: 'ready',
            query: target,
            files: response.data?.data?.files || [],
          });
        })
        .catch((error) => {
          if (current !== requestId.current) return;
          setState({
            status: 'error',
            query: target,
            statusCode: error?.response?.status,
          });
        });
    },
    [get],
  );

  const initialLookupDone = React.useRef(false);
  React.useEffect(() => {
    if (initialLookupDone.current || !initialQuery.trim()) return;
    initialLookupDone.current = true;
    lookup(initialQuery);
  }, [initialQuery, lookup]);

  function handleSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    lookup(query);
  }

  return (
    <Page.Main>
      <Page.Title>Media usage</Page.Title>
      <Layouts.Header
        title="Media usage"
        subtitle="Find where a media file is used from its link, file name or ID."
      />
      <Layouts.Content>
        <Flex direction="column" alignItems="stretch" gap={4}>
          <Box background="neutral0" hasRadius shadow="tableShadow" padding={5}>
            <form onSubmit={handleSubmit}>
              <Field.Root name="media-usage-query">
                <Field.Label>Media link, file name or ID</Field.Label>
                <Flex gap={2} alignItems="flex-end" wrap="wrap">
                  <Box flex="1 1 20rem" minWidth="0">
                    <TextInput
                      placeholder="https://airi.utcluj.ro/strapi/uploads/photo.jpg"
                      value={query}
                      onChange={(event: React.ChangeEvent<HTMLInputElement>) =>
                        setQuery(event.target.value)
                      }
                    />
                  </Box>
                  <Button
                    type="submit"
                    startIcon={<Search />}
                    loading={state.status === 'loading'}
                    disabled={!query.trim() || state.status === 'loading'}
                  >
                    Find usage
                  </Button>
                </Flex>
              </Field.Root>
            </form>
            <Typography variant="pi" textColor="neutral500" marginTop={3}>
              Accepts a full or relative media URL, a file name, a Strapi asset link with{' '}
              <code>assetId</code>, or a numeric file ID.
            </Typography>
          </Box>

          <LookupResults state={state} />
        </Flex>
      </Layouts.Content>
    </Page.Main>
  );
}
