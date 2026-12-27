---
paths: any
when: it writes, moves, deletes or converts anything a person keeps, or changes the shape of a saved file, a setting or a database
---

# Nothing saved is lost

1. **Old data opens.** Take a file, a settings file or a database as the released version writes it, open it with the
   branch, change one thing, and compare the rest: every other byte or row is as it was.
2. **Older code survives new data.** Open what the branch wrote with main. It works, or it refuses without damage.
   When neither can hold, the change needs a migration and the user hears it before it lands.
3. **A write that is cut off** (the process killed halfway, a full disk) leaves the old version or the new one, never a half.
4. **Two writers**: something else changes the same file between the read and the write. Neither change vanishes in silence.
5. **A delete can be taken back**, or it asked first and said it cannot.
6. **Running it twice** changes nothing the second time.

Everything runs on a copy in a temporary folder. The user's own data is never the test.

**Say:** `saved data: old opened by new <ok or what broke>; new opened by old <…>; cut off <…>; two writers <…>; twice <…>`
