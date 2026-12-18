import * as QRCode from "qrcode";
import { View } from "react-native";
import Svg, { Path, Rect } from "react-native-svg";
import { colors } from "@/theme";

const MARGIN_MODULES = 4;

/** The Pix QR, drawn with SVG from the copy-and-paste code (no image, no network). */
export function PixQr({ value, size = 200 }: { value: string; size?: number }) {
  const code = QRCode.create(value, { errorCorrectionLevel: "M" });
  const count = code.modules.size;
  const side = count + MARGIN_MODULES * 2;
  let modules = "";
  for (let row = 0; row < count; row += 1) {
    for (let col = 0; col < count; col += 1) {
      if (code.modules.data[row * count + col] === 1) {
        modules += `M${col + MARGIN_MODULES} ${row + MARGIN_MODULES}h1v1h-1z`;
      }
    }
  }
  return (
    <View
      accessible
      accessibilityRole="image"
      accessibilityLabel="QR Code do Pix"
      style={{ width: size, height: size, backgroundColor: colors.surface }}
    >
      <Svg width={size} height={size} viewBox={`0 0 ${side} ${side}`}>
        <Rect x={0} y={0} width={side} height={side} fill={colors.surface} />
        <Path d={modules} fill={colors.label} />
      </Svg>
    </View>
  );
}
