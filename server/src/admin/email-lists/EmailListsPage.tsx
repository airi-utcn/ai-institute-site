import * as React from "react";
import {
  Badge,
  Box,
  Button,
  Checkbox,
  Divider,
  Field,
  Flex,
  LinkButton,
  SingleSelect,
  SingleSelectOption,
  TextInput,
  Typography,
} from "@strapi/design-system";
import { Layouts, Page, useClipboard, useFetchClient, useNotification } from "@strapi/strapi/admin";
import {
  ALL,
  NONE,
  copyableAddresses,
  describePerson,
  emailAddresses,
  filterPeople,
  groupPeople,
  invalidEmailCount,
  isEmail,
  mailtoHref,
  mailtoMayBeTruncated,
  missingEmailCount,
  personTypeLabel,
  type EmailGroup,
  type EmailOptions,
  type EmailPerson,
  type GroupBy,
} from "./email-lists";

interface PeopleEmailResponse {
  data: {
    generatedAt: string;
    people: EmailPerson[];
    options: EmailOptions;
  };
}

interface ReadyState {
  status: "ready";
  generatedAt: string;
  people: EmailPerson[];
  options: EmailOptions;
}

type PageState =
  | { status: "loading" }
  | { status: "error"; statusCode?: number }
  | ReadyState;

const GROUP_BY_OPTIONS: Array<{ value: GroupBy; label: string }> = [
  { value: "type", label: "Person type" },
  { value: "department", label: "Department" },
  { value: "team", label: "Team" },
  { value: "all", label: "One list for everyone" },
];

function plural(count: number, singular: string, pluralForm = `${singular}s`): string {
  return `${count} ${count === 1 ? singular : pluralForm}`;
}

function GroupCard({
  group,
  onCopy,
}: {
  group: EmailGroup;
  onCopy: (emails: string[]) => void;
}) {
  const emails = React.useMemo(() => emailAddresses(group.people), [group.people]);
  const missing = missingEmailCount(group.people);
  const invalid = invalidEmailCount(group.people);
  const href = React.useMemo(() => mailtoHref(emails), [emails]);
  const mayBeTruncated = mailtoMayBeTruncated(href);

  return (
    <Box background="neutral0" hasRadius shadow="tableShadow" padding={5}>
      <Flex
        direction={{ initial: "column", medium: "row" }}
        alignItems={{ initial: "stretch", medium: "center" }}
        justifyContent="space-between"
        gap={4}
      >
        <Box>
          <Typography tag="h2" variant="delta">
            {group.label}
          </Typography>
          <Typography variant="pi" textColor="neutral600">
            {plural(group.people.length, "person", "people")} ·{" "}
            {plural(emails.length, "unique address", "unique addresses")}
            {missing > 0 ? ` · ${plural(missing, "person", "people")} without an email` : null}
            {invalid > 0 ? ` · ${plural(invalid, "invalid address", "invalid addresses")}` : null}
          </Typography>
        </Box>

        <Flex gap={2} wrap="wrap">
          {href ? (
            <LinkButton href={href}>Open in mail app</LinkButton>
          ) : (
            <Button disabled>Open in mail app</Button>
          )}
          <Button
            type="button"
            variant="secondary"
            disabled={emails.length === 0}
            onClick={() => onCopy(emails)}
          >
            Copy addresses
          </Button>
        </Flex>
      </Flex>

      {mayBeTruncated ? (
        <Box marginTop={3}>
          <Typography variant="pi" textColor="warning700">
            This list is large ({plural(emails.length, "address", "addresses")}). Some mail apps
            shorten very long mail links; use <strong>Copy addresses</strong> if not every recipient
            appears.
          </Typography>
        </Box>
      ) : null}

      <Divider marginTop={4} marginBottom={4} />

      <Box maxHeight="22rem" overflow="auto">
        <ul style={{ listStyle: "none", margin: 0, padding: 0 }}>
          {group.people.map((person) => (
            <li key={person.documentId}>
              <Flex alignItems="center" justifyContent="space-between" gap={4} paddingTop={1} paddingBottom={1}>
                <Box>
                  <Typography fontWeight="semiBold">{person.name}</Typography>
                  <Typography variant="pi" textColor="neutral600">
                    {describePerson(person)}
                  </Typography>
                </Box>
                <Box textAlign="right">
                  {person.email ? (
                    <Typography variant="pi" textColor={isEmail(person.email) ? "neutral800" : "danger600"}>
                      {person.email}
                    </Typography>
                  ) : (
                    <Badge variant="neutral">No email</Badge>
                  )}
                </Box>
              </Flex>
            </li>
          ))}
        </ul>
      </Box>
    </Box>
  );
}

function EmailListsContent({ state }: { state: ReadyState }) {
  const [groupBy, setGroupBy] = React.useState<GroupBy>("type");
  const [selectedTypes, setSelectedTypes] = React.useState<string[]>([]);
  const [departmentId, setDepartmentId] = React.useState<string>(ALL);
  const [teamId, setTeamId] = React.useState<string>(ALL);
  const [query, setQuery] = React.useState("");
  const { copy } = useClipboard();
  const { toggleNotification } = useNotification();

  const filtered = React.useMemo(
    () =>
      filterPeople(state.people, {
        types: selectedTypes,
        departmentId,
        teamId,
        query,
      }),
    [state.people, selectedTypes, departmentId, teamId, query],
  );

  const groups = React.useMemo(() => groupPeople(filtered, groupBy), [filtered, groupBy]);
  const allEmails = React.useMemo(() => emailAddresses(filtered), [filtered]);

  const toggleType = (type: string, checked: boolean) => {
    setSelectedTypes((current) => {
      if (checked) return current.includes(type) ? current : [...current, type];
      return current.filter((value) => value !== type);
    });
  };

  const resetFilters = () => {
    setSelectedTypes([]);
    setDepartmentId(ALL);
    setTeamId(ALL);
    setQuery("");
  };

  const copyEmails = async (emails: string[]) => {
    const copied = await copy(copyableAddresses(emails));
    toggleNotification({
      type: copied ? "success" : "danger",
      message: copied
        ? `Copied ${plural(emails.length, "email address", "email addresses")}.`
        : "Could not copy the addresses to the clipboard.",
    });
  };

  return (
    <>
      <Box background="primary100" hasRadius padding={4}>
        <Typography>
          This page is available only to admins who can read People in the Content Manager. Strapi
          does not send anything: <strong>Open in mail app</strong> starts a new message in your
          default mail app with the addresses in BCC. Only published profiles are listed.
        </Typography>
      </Box>

      <Box background="neutral0" hasRadius shadow="tableShadow" padding={5} marginTop={6}>
        <Flex direction="column" alignItems="stretch" gap={5}>
          <Flex wrap="wrap" gap={4} alignItems="flex-end">
            <Box width="16rem">
              <Field.Root name="email-list-group-by">
                <Field.Label>Group by</Field.Label>
                <SingleSelect
                  aria-label="Group by"
                  value={groupBy}
                  onChange={(value) => setGroupBy(String(value) as GroupBy)}
                >
                  {GROUP_BY_OPTIONS.map((option) => (
                    <SingleSelectOption key={option.value} value={option.value}>
                      {option.label}
                    </SingleSelectOption>
                  ))}
                </SingleSelect>
              </Field.Root>
            </Box>

            <Box width="16rem">
              <Field.Root name="email-list-department">
                <Field.Label>Department</Field.Label>
                <SingleSelect
                  aria-label="Department"
                  value={departmentId}
                  onChange={(value) => setDepartmentId(String(value))}
                >
                  <SingleSelectOption value={ALL}>All departments</SingleSelectOption>
                  <SingleSelectOption value={NONE}>No department</SingleSelectOption>
                  {state.options.departments.map((department) => (
                    <SingleSelectOption key={department.documentId} value={department.documentId}>
                      {department.name}
                    </SingleSelectOption>
                  ))}
                </SingleSelect>
              </Field.Root>
            </Box>

            <Box width="16rem">
              <Field.Root name="email-list-team">
                <Field.Label>Team</Field.Label>
                <SingleSelect
                  aria-label="Team"
                  value={teamId}
                  onChange={(value) => setTeamId(String(value))}
                >
                  <SingleSelectOption value={ALL}>All teams</SingleSelectOption>
                  <SingleSelectOption value={NONE}>No team</SingleSelectOption>
                  {state.options.teams.map((team) => (
                    <SingleSelectOption key={team.documentId} value={team.documentId}>
                      {team.name}
                    </SingleSelectOption>
                  ))}
                </SingleSelect>
              </Field.Root>
            </Box>

            <Box flex="1 1 14rem" minWidth="14rem">
              <Field.Root name="email-list-search">
                <Field.Label>Search</Field.Label>
                <TextInput
                  placeholder="Name or email address"
                  value={query}
                  onChange={(event: React.ChangeEvent<HTMLInputElement>) =>
                    setQuery(event.target.value)
                  }
                />
              </Field.Root>
            </Box>
          </Flex>

          <Box>
            <Typography variant="sigma" tag="h2">
              Filter by person type
            </Typography>
            <Flex wrap="wrap" gap={4} marginTop={2}>
              {state.options.types.map((type) => (
                <Checkbox
                  key={type}
                  checked={selectedTypes.includes(type)}
                  onCheckedChange={(checked) => toggleType(type, checked === true)}
                >
                  {personTypeLabel(type)}
                </Checkbox>
              ))}
            </Flex>
          </Box>

          <Flex justifyContent="space-between" alignItems="center" wrap="wrap" gap={3}>
            <Typography variant="pi" textColor="neutral600">
              {plural(filtered.length, "person", "people")} match ·{" "}
              {plural(allEmails.length, "unique email address", "unique email addresses")}
            </Typography>
            <Button type="button" variant="tertiary" onClick={resetFilters}>
              Reset filters
            </Button>
          </Flex>
        </Flex>
      </Box>

      <Box marginTop={6}>
        {groups.length === 0 ? (
          <Box background="neutral0" hasRadius shadow="tableShadow" padding={6}>
            <Typography textColor="neutral600">
              No people match these filters. Try clearing the search or selecting a different
              department or team.
            </Typography>
          </Box>
        ) : (
          <Flex direction="column" alignItems="stretch" gap={4}>
            {groups.map((group) => (
              <GroupCard key={group.key} group={group} onCopy={copyEmails} />
            ))}
          </Flex>
        )}
      </Box>

      <Typography variant="pi" textColor="neutral500" marginTop={4}>
        Generated {new Date(state.generatedAt).toLocaleString()}. People who should be on the site
        but are missing here may still be drafts; publish their profile first.
      </Typography>
    </>
  );
}

export default function EmailListsPage() {
  const { get } = useFetchClient();
  const [state, setState] = React.useState<PageState>({ status: "loading" });

  React.useEffect(() => {
    let cancelled = false;

    get<PeopleEmailResponse>("/people-emails")
      .then((response) => {
        if (cancelled) return;
        const data = response.data.data;
        setState({
          status: "ready",
          generatedAt: data.generatedAt,
          people: data.people,
          options: data.options,
        });
      })
      .catch((error) => {
        if (cancelled) return;
        setState({
          status: "error",
          statusCode: error?.response?.status,
        });
      });

    return () => {
      cancelled = true;
    };
  }, [get]);

  if (state.status === "loading") {
    return <Page.Loading>Loading email lists.</Page.Loading>;
  }

  if (state.status === "error") {
    if (state.statusCode === 403) {
      return <Page.NoPermissions />;
    }
    return <Page.Error />;
  }

  return (
    <Page.Main>
      <Page.Title>Email lists</Page.Title>
      <Layouts.Header
        title="Email lists"
        subtitle="Build a mailing list from People profiles and open it in your own email app."
      />
      <Layouts.Content>
        <EmailListsContent state={state} />
      </Layouts.Content>
    </Page.Main>
  );
}
