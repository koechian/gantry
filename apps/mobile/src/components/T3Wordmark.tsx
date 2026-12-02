import type { ColorValue } from "react-native";
import Svg, { Path } from "react-native-svg";
import { withUniwind } from "uniwind";

const ThemedPath = withUniwind(Path);

export function T3Wordmark(props: {
  readonly height: number;
  readonly color?: ColorValue;
  readonly colorClassName?: string;
}) {
  const aspectRatio = 88 / 72;
  return (
    <Svg
      // oxlint-disable-next-line t3code/no-untranslated-copy -- product name
      accessibilityLabel="Gantry"
      height={props.height}
      width={props.height * aspectRatio}
      viewBox="20 28 88 72"
    >
      <ThemedPath
        d="M23 28H105C106.657 28 108 29.3431 108 31V39C108 40.6569 106.657 42 105 42H100V97C100 98.6569 98.6569 100 97 100H89C87.3431 100 86 98.6569 86 97V42H70V56H72C74.2091 56 76 57.7909 76 60V74C76 76.2091 74.2091 78 72 78H56C53.7909 78 52 76.2091 52 74V60C52 57.7909 53.7909 56 56 56H58V42H42V97C42 98.6569 40.6569 100 39 100H31C29.3431 100 28 98.6569 28 97V42H23C21.3431 42 20 40.6569 20 39V31C20 29.3431 21.3431 28 23 28Z"
        color={props.color}
        colorClassName={props.colorClassName}
        fill="currentColor"
      />
    </Svg>
  );
}
