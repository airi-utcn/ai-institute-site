import Image from "next/image";
import LogoLight from "../../public/media/Logos/LogoLight.svg";
import LogoDark from "../../public/media/Logos/LogoDark.svg";

/**
 * Renders both logo variants and lets the pre-paint `dark` class on <html>
 * choose one. This avoids showing the light logo briefly when a visitor loads
 * the site in dark mode and React is still hydrating the theme context.
 */
export default function ThemeLogo({
  width = 144,
  height = 40,
  className = "",
  alt = "AIRI Logo",
  eager = false,
  sizes,
}) {
  const loading = eager ? "eager" : "lazy";

  return (
    <>
      <Image
        src={LogoLight}
        alt={alt}
        width={width}
        height={height}
        sizes={sizes}
        loading={loading}
        className={`block dark:hidden ${className}`.trim()}
      />
      <Image
        src={LogoDark}
        alt=""
        aria-hidden="true"
        width={width}
        height={height}
        sizes={sizes}
        loading={loading}
        className={`hidden dark:block ${className}`.trim()}
      />
    </>
  );
}
