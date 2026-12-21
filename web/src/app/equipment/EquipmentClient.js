"use client";
import { useEffect, useState } from "react";
import { motion, AnimatePresence } from "framer-motion";
import { FaBoxOpen, FaInfoCircle } from "react-icons/fa";
import EquipmentCard from "@/components/equipment/EquipmentCard";
import RichMarkdown from "@/components/shared/RichMarkdown";
import { EmptyState, ErrorState, LoadingState } from "@/components/shared/States";
import { localized } from "@/lib/i18n";

const containerVariants = {
  hidden: { opacity: 0 },
  show: {
    opacity: 1,
    transition: { staggerChildren: 0.04, delayChildren: 0.05 },
  },
};

const itemVariants = {
  hidden: { opacity: 0, y: 12 },
  show: { opacity: 1, y: 0 },
};

export default function EquipmentClient({ notice = "", locale = "en" }) {
  const [assets, setAssets] = useState(null);
  const [loadFailed, setLoadFailed] = useState(false);
  const [reloadKey, setReloadKey] = useState(0);
  const hasNotice = typeof notice === "string" && notice.trim().length > 0;

  const loadingLabel = localized(locale, {
    en: "Loading equipment…",
    ro: "Se încarcă echipamentul…",
  });
  const errorMessage = localized(locale, {
    en: "Could not load the equipment list. Please try again later.",
    ro: "Lista echipamentelor nu a putut fi încărcată. Încearcă din nou mai târziu.",
  });
  const retryLabel = localized(locale, { en: "Try again", ro: "Încearcă din nou" });
  const emptyTitle = localized(locale, {
    en: "No equipment available yet.",
    ro: "Nu există echipamente momentan.",
  });

  useEffect(() => {
    let cancelled = false;
    setLoadFailed(false);
    setAssets(null);

    fetch("/api/equipment")
      .then(async (res) => {
        if (!res.ok) {
          throw new Error("Could not load equipment");
        }
        return res.json();
      })
      .then((data) => {
        if (!cancelled) setAssets(Array.isArray(data) ? data : []);
      })
      .catch(() => {
        if (!cancelled) {
          setAssets(null);
          setLoadFailed(true);
        }
      });

    return () => {
      cancelled = true;
    };
  }, [reloadKey]);

  return (
    <div className="page-container">
      <div className="content-wrapper content-padding">
        <motion.div
          className="page-header"
          initial={false}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.5 }}
        >
          <h1 className="page-header-title">Equipment</h1>
          <p className="page-header-subtitle">
            Browse available equipment and submit a reservation request
          </p>
        </motion.div>

        {hasNotice && (
          <div
            className="notice notice-info max-w-3xl mx-auto mb-8 text-left"
            role="note"
            aria-label="Equipment request information"
          >
            <div className="flex items-start gap-3">
              <FaInfoCircle
                className="w-5 h-5 mt-0.5 flex-shrink-0 text-primary-600 dark:text-primary-400"
                aria-hidden="true"
              />
              <RichMarkdown
                content={notice}
                className="text-sm leading-relaxed"
              />
            </div>
          </div>
        )}

        {loadFailed && (
          <ErrorState
            className="mb-6"
            title={localized(locale, {
              en: "Unable to load equipment",
              ro: "Nu am putut încărca echipamentele",
            })}
            message={errorMessage}
            retryLabel={retryLabel}
            onRetry={() => setReloadKey((key) => key + 1)}
          />
        )}

        {!assets && !loadFailed && <LoadingState message={loadingLabel} />}

        <AnimatePresence mode="wait">
          {!loadFailed && assets?.length === 0 ? (
            <motion.div
              key="empty"
              initial={false}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
            >
              <EmptyState icon={FaBoxOpen} title={emptyTitle} className="py-16" />
            </motion.div>
          ) : !loadFailed && assets ? (
            <motion.div
              key="grid"
              className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4 items-stretch"
              variants={containerVariants}
              initial={false}
              animate="show"
            >
              {assets.map((a) => (
                <EquipmentCard key={a.id} asset={a} variants={itemVariants} />
              ))}
            </motion.div>
          ) : null}
        </AnimatePresence>
      </div>
    </div>
  );
}
