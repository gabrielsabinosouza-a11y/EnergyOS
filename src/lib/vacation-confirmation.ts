export async function runVacationActivationAfterConfirmation(
  confirmed: boolean,
  activate: () => Promise<unknown>,
): Promise<void> {
  if (confirmed) await activate();
}
