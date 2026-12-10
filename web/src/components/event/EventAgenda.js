function formatTime(time) {
  return time?.slice(0, 5);
}

export default function EventAgenda({ agenda }) {
  return (
    <ol className="space-y-3">
      {agenda.map((item, index) => {
        const time = [formatTime(item.startTime), formatTime(item.endTime)].filter(Boolean).join(" – ");
        const speakers = item.speakers.map((speaker) => speaker.name).filter(Boolean).join(", ");
        return (
          <li key={item.id ?? index} className="rounded-lg border border-gray-200 p-3 dark:border-gray-800">
            <div className="flex flex-wrap justify-between gap-2">
              <p className="font-semibold">{item.title}</p>
              {time && <p className="text-sm text-gray-600 dark:text-gray-300">{time}</p>}
            </div>
            {speakers && <p className="mt-1 text-sm">{speakers}</p>}
            {item.description && <p className="mt-1 text-sm text-gray-600 dark:text-gray-300">{item.description}</p>}
          </li>
        );
      })}
    </ol>
  );
}
