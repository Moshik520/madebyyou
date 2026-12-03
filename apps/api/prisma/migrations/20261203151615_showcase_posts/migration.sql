-- CreateTable
CREATE TABLE "showcase_posts" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "designVersionId" TEXT NOT NULL,
    "text" TEXT NOT NULL,
    "hidden" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "showcase_posts_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "showcase_posts_designVersionId_key" ON "showcase_posts"("designVersionId");

-- CreateIndex
CREATE INDEX "showcase_posts_hidden_createdAt_idx" ON "showcase_posts"("hidden", "createdAt");

-- CreateIndex
CREATE INDEX "showcase_posts_userId_idx" ON "showcase_posts"("userId");

-- AddForeignKey
ALTER TABLE "showcase_posts" ADD CONSTRAINT "showcase_posts_userId_fkey" FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "showcase_posts" ADD CONSTRAINT "showcase_posts_designVersionId_fkey" FOREIGN KEY ("designVersionId") REFERENCES "design_versions"("id") ON DELETE CASCADE ON UPDATE CASCADE;
