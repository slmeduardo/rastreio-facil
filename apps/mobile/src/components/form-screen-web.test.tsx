import { fireEvent, render, screen } from "@testing-library/react-native";
import { Pressable, Text } from "react-native";
// The preset is iOS: the web file is imported by its explicit path.
import { FormScreen } from "./form-screen.web";
import { useFormSubmit } from "./form-submit-context";

function Submit() {
  const form = useFormSubmit();
  return (
    <Pressable accessibilityRole="button" onPress={() => form?.requestSubmit()}>
      <Text>Entrar</Text>
    </Pressable>
  );
}

describe("FormScreen (web)", () => {
  it("without HTMLFormElement.requestSubmit (Safari < 16), submits directly", async () => {
    // The test renderer has no DOM: the form ref has no requestSubmit, like an old Safari.
    const onSubmit = jest.fn();
    await render(
      <FormScreen onSubmit={onSubmit}>
        <Submit />
      </FormScreen>,
    );
    await fireEvent.press(screen.getByRole("button", { name: "Entrar" }));
    expect(onSubmit).toHaveBeenCalledTimes(1);
  });
});
