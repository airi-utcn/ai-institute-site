import * as React from "react";
import {
  Badge,
  Box,
  Button,
  Divider,
  Field,
  Flex,
  LinkButton,
  MultiSelect,
  MultiSelectOption,
  SingleSelect,
  SingleSelectOption,
  Tag,
  TextInput,
  Typography,
} from "@strapi/design-system";
import { Cross } from "@strapi/icons";
import { Layouts, Page, useClipboard, useFetchClient, useNotification } from "@strapi/strapi/admin";
import {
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
  personSubtypeLabel,
  personTypeLabel,
  type EmailGroup,
  type EmailOptions,
  type EmailPerson,
  type EmailStatus,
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

interface FilterOption {
  value: string;
  label: string;
}

interface ActiveFilter {
  key: string;
  label: string;
  onRemove: () => void;
}

const GROUP_BY_OPTIONS: Array<{ value: GroupBy; label: string }> = [
  { value: "type", label: "Person type" },
  { value: "subtype", label: "Person sub-type" },
  { value: "department", label: "Department" },
  { value: "team", label: "Team" },
  { value: "project", label: "Project" },
  { value: "all", label: "One list for everyone" },
];

const EMAIL_STATUS_LABELS: Record<EmailStatus, string> = {
  has: "Has a valid email",
  missing: "Missing an email",
  invalid: "Invalid email address",
};

const EMAIL_STATUS_OPTIONS = (Object.keys(EMAIL_STATUS_LABELS) as EmailStatus[]).map((value) => ({
  value,
  label: EMAIL_STATUS_LABELS[value],
}));

function plural(count: number, singular: string, pluralForm = `${singular}s`): string {
  return `${count} ${count === 1 ? singular : pluralForm}`;
}

function FilterMultiSelect({
  name,
  label,
  allLabel,
  options,
  value,
  onChange,
}: {
  name: string;
  label: string;
  allLabel: string;
  options: FilterOption[];
  value: string[];
  onChange: (value: string[]) => void;
}) {
  const labels = React.useMemo(
    () => new Map(options.map((option) => [option.value, option.label])),
    [options],
  );

  const summarize = (values?: string[]) => {
    if (!values || values.length === 0) return allLabel;
    if (values.length === 1) return labels.get(values[0]) || values[0];
    if (values.length === 2) {
      return values.map((item) => labels.get(item) || item).join(", ");
    }
    return `${values.length} selected`;
  };

  return (
    <Box flex="1 1 15rem" minWidth="15rem" maxWidth="22rem">
      <Field.Root name={name}>
        <Field.Label>{label}</Field.Label>
        <MultiSelect
          aria-label={label}
          placeholder={allLabel}
          value={value}
          onChange={onChange}
          onClear={() => onChange([])}
          customizeContent={summarize}
        >
          {options.map((option) => (
            <MultiSelectOption key={option.value} value={option.value}>
              {option.label}
            </MultiSelectOption>
          ))}
        </MultiSelect>
      </Field.Root>
    </Box>
  );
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
  const [selectedSubtypes, setSelectedSubtypes] = React.useState<string[]>([]);
  const [selectedTitles, setSelectedTitles] = React.useState<string[]>([]);
  const [selectedDepartments, setSelectedDepartments] = React.useState<string[]>([]);
  const [selectedTeams, setSelectedTeams] = React.useState<string[]>([]);
  const [selectedProjects, setSelectedProjects] = React.useState<string[]>([]);
  const [selectedEmailStatuses, setSelectedEmailStatuses] = React.useState<EmailStatus[]>([]);
  const [query, setQuery] = React.useState("");
  const { copy } = useClipboard();
  const { toggleNotification } = useNotification();

  const types = state.options.types || [];
  const subtypes = state.options.subtypes || [];
  const titles = state.options.titles || [];
  const departments = state.options.departments || [];
  const teams = state.options.teams || [];
  const projects = state.options.projects || [];

  const typeOptions = React.useMemo<FilterOption[]>(
    () => [
      ...types.map((type) => ({ value: type, label: personTypeLabel(type) })),
      { value: NONE, label: "No person type" },
    ],
    [types],
  );

  // Sub-types are only meaningful inside their person type. When types are
  // selected, narrow the sub-type choices to those types.
  const subtypeOptions = React.useMemo<FilterOption[]>(() => {
    if (selectedTypes.length === 1 && selectedTypes[0] === NONE) {
      return [{ value: NONE, label: "No sub-type" }];
    }

    const concreteTypes = selectedTypes.filter((type) => type !== NONE);
    const seen = new Set<string>();
    const options = subtypes
      .filter((option) => {
        if (concreteTypes.length > 0 && !concreteTypes.includes(option.type)) return false;
        if (seen.has(option.value)) return false;
        seen.add(option.value);
        return true;
      })
      .map((option) => ({
        value: option.value,
        label: personSubtypeLabel(option.type, option.value),
      }));

    return [{ value: NONE, label: "No sub-type" }, ...options];
  }, [subtypes, selectedTypes]);

  React.useEffect(() => {
    const allowed = new Set(subtypeOptions.map((option) => option.value));
    setSelectedSubtypes((current) => {
      const next = current.filter((value) => allowed.has(value));
      return next.length === current.length ? current : next;
    });
  }, [subtypeOptions]);

  const titleOptions = React.useMemo<FilterOption[]>(
    () => [
      ...titles.map((title) => ({ value: title, label: title })),
      { value: NONE, label: "No job title" },
    ],
    [titles],
  );

  const departmentOptions = React.useMemo<FilterOption[]>(
    () => [
      ...departments.map((department) => ({ value: department.documentId, label: department.name })),
      { value: NONE, label: "No department" },
    ],
    [departments],
  );

  const teamOptions = React.useMemo<FilterOption[]>(
    () => [
      ...teams.map((team) => ({ value: team.documentId, label: team.name })),
      { value: NONE, label: "No team" },
    ],
    [teams],
  );

  const projectOptions = React.useMemo<FilterOption[]>(
    () => [
      ...projects.map((project) => ({ value: project.documentId, label: project.title })),
      { value: NONE, label: "No project" },
    ],
    [projects],
  );

  const subtypeLabels = React.useMemo(() => {
    const labels = new Map<string, string>();
    for (const option of subtypes) {
      if (!labels.has(option.value)) {
        labels.set(option.value, personSubtypeLabel(option.type, option.value));
      }
    }
    return labels;
  }, [subtypes]);

  const departmentLabels = React.useMemo(
    () => new Map(departments.map((department) => [department.documentId, department.name])),
    [departments],
  );
  const teamLabels = React.useMemo(
    () => new Map(teams.map((team) => [team.documentId, team.name])),
    [teams],
  );
  const projectLabels = React.useMemo(
    () => new Map(projects.map((project) => [project.documentId, project.title])),
    [projects],
  );

  const filtered = React.useMemo(
    () =>
      filterPeople(state.people, {
        types: selectedTypes,
        subtypes: selectedSubtypes,
        titles: selectedTitles,
        departmentIds: selectedDepartments,
        teamIds: selectedTeams,
        projectIds: selectedProjects,
        emailStatuses: selectedEmailStatuses,
        query,
      }),
    [
      state.people,
      selectedTypes,
      selectedSubtypes,
      selectedTitles,
      selectedDepartments,
      selectedTeams,
      selectedProjects,
      selectedEmailStatuses,
      query,
    ],
  );

  const groups = React.useMemo(() => groupPeople(filtered, groupBy), [filtered, groupBy]);
  const allEmails = React.useMemo(() => emailAddresses(filtered), [filtered]);

  const activeFilters: ActiveFilter[] = [];

  for (const value of selectedTypes) {
    activeFilters.push({
      key: `type:${value}`,
      label: `Type: ${value === NONE ? "No person type" : personTypeLabel(value)}`,
      onRemove: () =>
        setSelectedTypes((current) => current.filter((item) => item !== value)),
    });
  }

  for (const value of selectedSubtypes) {
    activeFilters.push({
      key: `subtype:${value}`,
      label: `Sub-type: ${
        value === NONE ? "No sub-type" : subtypeLabels.get(value) || value
      }`,
      onRemove: () =>
        setSelectedSubtypes((current) => current.filter((item) => item !== value)),
    });
  }

  for (const value of selectedTitles) {
    activeFilters.push({
      key: `title:${value}`,
      label: `Title: ${value === NONE ? "No job title" : value}`,
      onRemove: () =>
        setSelectedTitles((current) => current.filter((item) => item !== value)),
    });
  }

  for (const value of selectedDepartments) {
    activeFilters.push({
      key: `department:${value}`,
      label: `Department: ${
        value === NONE ? "No department" : departmentLabels.get(value) || value
      }`,
      onRemove: () =>
        setSelectedDepartments((current) => current.filter((item) => item !== value)),
    });
  }

  for (const value of selectedTeams) {
    activeFilters.push({
      key: `team:${value}`,
      label: `Team: ${value === NONE ? "No team" : teamLabels.get(value) || value}`,
      onRemove: () => setSelectedTeams((current) => current.filter((item) => item !== value)),
    });
  }

  for (const value of selectedProjects) {
    activeFilters.push({
      key: `project:${value}`,
      label: `Project: ${
        value === NONE ? "No project" : projectLabels.get(value) || value
      }`,
      onRemove: () => setSelectedProjects((current) => current.filter((item) => item !== value)),
    });
  }

  for (const value of selectedEmailStatuses) {
    activeFilters.push({
      key: `email:${value}`,
      label: `Email: ${EMAIL_STATUS_LABELS[value]}`,
      onRemove: () =>
        setSelectedEmailStatuses((current) => current.filter((item) => item !== value)),
    });
  }

  const trimmedQuery = query.trim();
  if (trimmedQuery) {
    activeFilters.push({
      key: "search",
      label: `Search: "${trimmedQuery}"`,
      onRemove: () => setQuery(""),
    });
  }

  const resetFilters = () => {
    setSelectedTypes([]);
    setSelectedSubtypes([]);
    setSelectedTitles([]);
    setSelectedDepartments([]);
    setSelectedTeams([]);
    setSelectedProjects([]);
    setSelectedEmailStatuses([]);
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
          default mail app with the addresses in BCC. Only published profiles are listed. Project
          lists use the <strong>Individual contributors</strong> recorded on each published project.
        </Typography>
      </Box>

      <Box background="neutral0" hasRadius shadow="tableShadow" padding={5} marginTop={6}>
        <Flex direction="column" alignItems="stretch" gap={5}>
          <Box width="20rem" maxWidth="100%">
            <Field.Root name="email-list-group-by">
              <Field.Label>Group into lists by</Field.Label>
              <SingleSelect
                aria-label="Group into lists by"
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

          <Flex justifyContent="space-between" alignItems="flex-end" wrap="wrap" gap={3}>
            <Box>
              <Typography variant="sigma" tag="h2">
                Filters
              </Typography>
              <Typography variant="pi" textColor="neutral600">
                Pick any number of values in each filter. Values inside one filter are combined
                (OR); different filters are combined (AND).
              </Typography>
            </Box>
            <Button
              type="button"
              variant="tertiary"
              onClick={resetFilters}
              disabled={activeFilters.length === 0}
            >
              Clear filters
            </Button>
          </Flex>

          <Flex wrap="wrap" gap={4} alignItems="flex-end">
            <FilterMultiSelect
              name="email-list-types"
              label="Person types"
              allLabel="All person types"
              options={typeOptions}
              value={selectedTypes}
              onChange={setSelectedTypes}
            />

            <FilterMultiSelect
              name="email-list-subtypes"
              label="Sub-types"
              allLabel="All sub-types"
              options={subtypeOptions}
              value={selectedSubtypes}
              onChange={setSelectedSubtypes}
            />

            <FilterMultiSelect
              name="email-list-titles"
              label="Job titles"
              allLabel="All job titles"
              options={titleOptions}
              value={selectedTitles}
              onChange={setSelectedTitles}
            />

            <FilterMultiSelect
              name="email-list-departments"
              label="Departments"
              allLabel="All departments"
              options={departmentOptions}
              value={selectedDepartments}
              onChange={setSelectedDepartments}
            />

            <FilterMultiSelect
              name="email-list-teams"
              label="Teams"
              allLabel="All teams"
              options={teamOptions}
              value={selectedTeams}
              onChange={setSelectedTeams}
            />

            <FilterMultiSelect
              name="email-list-projects"
              label="Projects"
              allLabel="All projects"
              options={projectOptions}
              value={selectedProjects}
              onChange={setSelectedProjects}
            />

            <FilterMultiSelect
              name="email-list-statuses"
              label="Email status"
              allLabel="Any email status"
              options={EMAIL_STATUS_OPTIONS}
              value={selectedEmailStatuses}
              onChange={(values) => setSelectedEmailStatuses(values as EmailStatus[])}
            />

            <Box flex="1 1 18rem" minWidth="18rem" maxWidth="26rem">
              <Field.Root name="email-list-search">
                <Field.Label>Search</Field.Label>
                <TextInput
                  placeholder="Name, email, title, project, team…"
                  value={query}
                  onChange={(event: React.ChangeEvent<HTMLInputElement>) =>
                    setQuery(event.target.value)
                  }
                />
              </Field.Root>
            </Box>
          </Flex>

          {activeFilters.length > 0 ? (
            <Box>
              <Typography variant="sigma" tag="h3">
                Active filters ({activeFilters.length})
              </Typography>
              <Flex wrap="wrap" gap={2} marginTop={2}>
                {activeFilters.map((filter) => (
                  <Tag
                    key={filter.key}
                    icon={<Cross />}
                    label={`Remove ${filter.label} filter`}
                    onClick={filter.onRemove}
                  >
                    {filter.label}
                  </Tag>
                ))}
              </Flex>
            </Box>
          ) : null}

          <Flex justifyContent="space-between" alignItems="center" wrap="wrap" gap={3}>
            <Typography variant="pi" textColor="neutral600">
              {plural(filtered.length, "person", "people")} match ·{" "}
              {plural(allEmails.length, "unique email address", "unique email addresses")}
            </Typography>
          </Flex>
        </Flex>
      </Box>

      <Box marginTop={6}>
        {groups.length === 0 ? (
          <Box background="neutral0" hasRadius shadow="tableShadow" padding={6}>
            <Typography textColor="neutral600">
              No people match these filters. Try removing a filter or clearing the search.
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
