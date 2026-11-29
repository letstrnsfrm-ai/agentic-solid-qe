import { test, expect } from '@fixtures/app.fixture';
import { DirectorySearchP0DataBuilder } from '@data/directory-search-p0-data.builder';

test.describe("Admin opens Directory and executes Search [@p0 @smoke] (Compiled from Session Tape: directory-search-p0)", () => {
  test.use({ storageState: ".auth/standard.json" });

  test("Admin opens Directory and executes Search @p0 @smoke", async ({ directorySearchP0Page }) => {
    const persona = DirectorySearchP0DataBuilder.standard();
    void persona;
    await test.step("Verify Directory filter and execute default Search", async () => {
      await directorySearchP0Page.open("/web/index.php/directory/viewDirectory");
      await expect(directorySearchP0Page.viewDirectorySection.directoryHeading).toBeVisible();
      await directorySearchP0Page.viewDirectorySection.searchButton.click();
      await expect(directorySearchP0Page.viewDirectorySection.root.page()).toHaveURL(new RegExp("/web/index\\.php/directory/viewDirectory"));
      await expect(directorySearchP0Page.viewDirectorySection.root).toContainText(String(DirectorySearchP0DataBuilder.standard().expectedMessage));
    });
  });
});
